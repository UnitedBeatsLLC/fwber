import { Server, Socket } from 'socket.io';
import { createServer } from 'http';
import jwt from 'jsonwebtoken';
import prisma from './lib/prisma.js';
import { validateAudioSignal, buildAudioSignalEvent, userRoomName, AUDIO_SIGNAL_EVENT } from './lib/audio-signaling.js';
import { validateVideoSignal, buildVideoSignalEvent, VIDEO_SIGNAL_EVENT } from './lib/video-signaling.js';

interface AuthenticatedSocket extends Socket {
  user?: { id: number; name: string; };
}

// Global io instance for use in other modules
let ioInstance: Server | null = null;

export function getIO(): Server | null {
  return ioInstance;
}

export function setupSocketIO(httpServer: any) {
  const io = new Server(httpServer, {
    path: '/socket.io/',
    addTrailingSlash: true,
    transports: ['websocket', 'polling'],
    cors: {
      origin: [
        'https://www.fwber.online',
        'https://fwber.online',
        'https://www.fwber.com',
        'https://fwber.com',
        'http://localhost:3000',
      ],
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  ioInstance = io;

  // Authentication Middleware
  io.use(async (socket: AuthenticatedSocket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) {
      return next(new Error('Authentication error: No token provided'));
    }
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret') as any;
      const user = await prisma.users.findUnique({
        where: { id: BigInt(decoded.id) },
        select: { id: true, name: true },
      });
      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }
      socket.user = { id: Number(user.id), name: user.name };
      next();
    } catch (err) {
      next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket: AuthenticatedSocket) => {
    console.log(`[Socket.io] User connected: ${socket.user?.name} (ID: ${socket.user?.id})`);

    // Join user-specific room for private messages
    if (socket.user) {
      socket.join(`user:${socket.user.id}`);
    }

    socket.on('join_room', (roomId: string) => {
        socket.join(`room:${roomId}`);
        console.log(`[Socket.io] User ${socket.user?.id} joined room ${roomId}`);
    });

    socket.on('leave_room', (roomId: string) => {
        socket.leave(`room:${roomId}`);
        console.log(`[Socket.io] User ${socket.user?.id} left room ${roomId}`);
    });

    socket.on('send_room_message', async (data: { roomId: string, content: string }) => {
        if (!socket.user) return;
        io.to(`room:${data.roomId}`).emit('new_room_message', {
            roomId: data.roomId,
            senderId: socket.user.id,
            content: data.content,
            createdAt: new Date().toISOString()
        });
    });


    // Handle real-time messaging
    socket.on('send_message', async (data: { receiverId: number; content: string; is_encrypted?: boolean }) => {
      if (!socket.user) return;
      try {
        const message = await prisma.messages.create({
          data: {
            sender_id: BigInt(socket.user.id),
            receiver_id: BigInt(data.receiverId),
            content: data.content,
            // R1: persist the encryption flag the client reports. This
            // path stored ciphertext with is_encrypted=false, so history
            // rows lied about their content (previews and the history
            // mapper key off the flag; envelope shape is only a
            // fallback witness).
            is_encrypted: Boolean(data.is_encrypted),
            sent_at: new Date(),
            created_at: new Date(),
          },
        });

        // Emit to receiver's private room
        io.to(`user:${data.receiverId}`).emit('new_message', {
          id: Number(message.id),
          senderId: socket.user.id,
          content: message.content,
          is_encrypted: Boolean(data.is_encrypted),
          createdAt: message.created_at,
        });

        // Ack to sender
        socket.emit('message_sent', { id: Number(message.id) });
      } catch (err) {
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // Handle typing status
    socket.on('typing', (data: { receiverId: number }) => {
      if (!socket.user) return;
      io.to(`user:${data.receiverId}`).emit('user_typing', { senderId: socket.user.id });
    });

    // Handle stop typing
    socket.on('stop_typing', (data: { receiverId: number }) => {
      if (!socket.user) return;
      io.to(`user:${data.receiverId}`).emit('user_stop_typing', { senderId: socket.user.id });
    });

    // Audio Rooms WebRTC signaling over the socket directly (the REST
    // /signal endpoint relays the same way for clients that only POST).
    // Same contract as REST: validate, require both users to be room
    // participants, then deliver `AudioRoomSignal` to the target user room.
    socket.on('audio_signal', async (data: { roomId: number; target_user_id: number; type: string; payload?: any }) => {
      if (!socket.user) return;
      const senderId = socket.user.id;
      const roomId = Number(data?.roomId);
      const validated = validateAudioSignal(
        { target_user_id: data?.target_user_id, type: data?.type, payload: data?.payload },
        senderId,
      );
      if (!Number.isInteger(roomId) || roomId <= 0 || !validated.ok) {
        socket.emit('error', { message: 'Invalid audio signal' });
        return;
      }
      try {
        const roomKey = BigInt(roomId);
        const [senderRow, targetRow] = await Promise.all([
          prisma.audio_room_participants.findFirst({ where: { audio_room_id: roomKey, user_id: BigInt(senderId) } }),
          prisma.audio_room_participants.findFirst({ where: { audio_room_id: roomKey, user_id: BigInt(validated.signal.targetUserId) } }),
        ]);
        if (!senderRow || !targetRow) {
          socket.emit('error', { message: 'Both users must be room participants to signal' });
          return;
        }
        io.to(userRoomName(validated.signal.targetUserId))
          .emit(AUDIO_SIGNAL_EVENT, buildAudioSignalEvent(roomId, senderId, validated.signal));
      } catch (err) {
        socket.emit('error', { message: 'Failed to relay audio signal' });
      }
    });

    // 1-on-1 Video Call WebRTC signaling over Socket.io (mirrors POST /api/video/signal).
    socket.on('video_signal', async (data: { recipient_id?: number | string; receiver_id?: number | string; signal?: any; call_id?: number }) => {
      if (!socket.user) return;
      const senderId = socket.user.id;
      const validated = validateVideoSignal(data, senderId);
      if (!validated.ok) {
        socket.emit('error', { message: validated.error });
        return;
      }
      try {
        const senderBig = BigInt(senderId);
        const targetBig = BigInt(validated.value.targetUserId);
        const blocked = await prisma.blocks.findFirst({
          where: {
            OR: [
              { blocker_id: senderBig, blocked_id: targetBig },
              { blocker_id: targetBig, blocked_id: senderBig },
            ],
          },
          select: { id: true },
        });
        if (blocked) {
          socket.emit('error', { message: 'Cannot signal this user' });
          return;
        }
        io.to(userRoomName(validated.value.targetUserId))
          .emit(VIDEO_SIGNAL_EVENT, buildVideoSignalEvent(senderId, validated.value));
      } catch {
        socket.emit('error', { message: 'Failed to relay video signal' });
      }
    });

    // Handle read receipts
    socket.on('mark_read', (data: { senderId: number }) => {
      if (!socket.user) return;
      io.to(`user:${data.senderId}`).emit('messages_read', { readerId: socket.user.id });
    });

    // Handle online/offline status
    socket.on('disconnect', () => {
      console.log(`[Socket.io] User disconnected: ${socket.user?.id}`);
      if (socket.user) {
        socket.broadcast.emit('user_offline', { userId: socket.user.id });
      }
    });
  });

  return io;
}

/**
 * Push a real-time notification to a specific user
 */
export function pushToUser(userId: number, event: string, data: any) {
  if (ioInstance) {
    ioInstance.to(`user:${userId}`).emit(event, data);
  }
}

/**
 * Push a new match notification to both users
 */
export function pushMatchNotification(user1Id: number, user2Id: number, matchData: any) {
  pushToUser(user1Id, 'new_match', matchData);
  pushToUser(user2Id, 'new_match', matchData);
}

/**
 * Push a notification event
 */
export function pushNotification(userId: number, notification: any) {
  pushToUser(userId, 'notification', notification);
}
