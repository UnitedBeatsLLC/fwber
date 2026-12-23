import { useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api/client';
import { logWebSocket } from '@/lib/logger';
import { mapHistoryMessage, mergeChatMessages } from '@/lib/chat-history';
import { looksLikeCiphertext } from '@/lib/message-preview';

import type {
  ChatMessage,
  TypingIndicator,
} from '@/lib/types/realtime';

// ─── Singleton socket shared across all hook instances ───
let _socket: Socket | null = null;

/**
 * Shared accessor for the singleton Socket.io connection.
 * Audio Rooms signaling (useWebRTC) subscribes through here so voice
 * signals ride the same authenticated socket as chat instead of the
 * legacy Echo/Reverb channel the TS backend never broadcasts on.
 * Returns null until useSocketLogic has connected.
 */
export function getSharedSocket(): Socket | null {
  return _socket;
}
let _connectionCount = 0;
let _listenersAttached = false;
let _videoSignalSeq = 0;
const _chatMessages: ChatMessage[] = [];
const _typingIndicators: TypingIndicator[] = [];
const _videoSignals: any[] = [];
type Setter<T> = (val: T | ((prev: T) => T)) => void;
const _chatMessageSetters = new Set<Setter<ChatMessage[]>>();
const _typingSetters = new Set<Setter<TypingIndicator[]>>();
const _videoSignalSetters = new Set<Setter<any[]>>();

const _connectedSetters = new Set<Setter<boolean>>();
const _reconnectAttemptsSetters = new Set<Setter<number>>();
const _eventAttendeesSetters = new Set<Setter<Record<string, {userId: number, lat: number, lng: number, timestamp: Date}>>>();

let _eventAttendeesLocations: Record<string, {userId: number, lat: number, lng: number, timestamp: Date}> = {};

function attachListeners(socket: Socket, userId: string | undefined) {
  if (_listenersAttached) return;
  _listenersAttached = true;

  socket.on('connect', () => {
    // Socket connected — _connectedSetters handle UI state
    _connectedSetters.forEach(s => s(true));
  });


  socket.on('disconnect', (reason) => {
    console.warn('[Socket.io] Disconnected:', reason);
    _connectedSetters.forEach(s => s(false));
  });

  socket.io.on('reconnect_attempt', (attempt) => {
    _reconnectAttemptsSetters.forEach(s => s(attempt));
  });

  socket.io.on('reconnect', () => {
    _reconnectAttemptsSetters.forEach(s => s(0));
  });

  socket.on('connect_error', (error) => {

    console.warn('[Socket.io] Connection error:', error.message);
  });

  socket.on('new_message', (data: any) => {
    logWebSocket.messageReceived('chat_message', String(data.senderId));
    const newMessage: ChatMessage = {
      id: data.id,
      from_user_id: String(data.senderId),
      to_user_id: String(userId),
      content: data.content,
      timestamp: data.createdAt,
      status: 'delivered',
      is_encrypted: Boolean(data.is_encrypted) || looksLikeCiphertext(data.content),
    };
    _chatMessages.push(newMessage);
    const snapshot = [..._chatMessages];
    _chatMessageSetters.forEach(s => s(snapshot));
  });

  socket.on('location_updated', (data: { userId: number, lat: number, lng: number, timestamp: Date }) => {
    _eventAttendeesLocations = {
      ..._eventAttendeesLocations,
      [data.userId.toString()]: {
        userId: data.userId,
        lat: data.lat,
        lng: data.lng,
        timestamp: data.timestamp
      }
    };
    const snapshot = { ..._eventAttendeesLocations };
    _eventAttendeesSetters.forEach(s => s(snapshot));
  });

  socket.on('user_typing', (data: any) => {
    const indicator: TypingIndicator = {
      from_user_id: String(data.senderId),
      to_user_id: String(userId),
      is_typing: true,
      timestamp: new Date().toISOString(),
    };
    // Remove existing indicator for this user, then add new one
    const idx = _typingIndicators.findIndex(i => i.from_user_id === indicator.from_user_id);
    if (idx !== -1) _typingIndicators.splice(idx, 1);
    _typingIndicators.push(indicator);
    const snapshot = [..._typingIndicators];
    _typingSetters.forEach(s => s(snapshot));

    // Auto-remove after 3 seconds
    setTimeout(() => {
      const i = _typingIndicators.findIndex(t => t.from_user_id === indicator.from_user_id);
      if (i !== -1) _typingIndicators.splice(i, 1);
      const snap = [..._typingIndicators];
      _typingSetters.forEach(s => s(snap));
    }, 3000);
  });

  const pushVideoSignal = (entry: any) => {
    _videoSignals.push({ ...entry, _seq: ++_videoSignalSeq });
    if (_videoSignals.length > 100) _videoSignals.shift();
    const snapshot = [..._videoSignals];
    _videoSignalSetters.forEach(s => s(snapshot));
  };

  socket.on('VideoCallSignal', (payload: any) => {
    if (!payload) return;
    pushVideoSignal(payload);
  });

  // `POST /api/video/initiate` emits `video_call_incoming` with `{ call_id, caller_id, caller_name, started_at }`
  // immediately before the WebRTC SDP offer arrives. Pushing a typed `'ringing'` frame keeps `call_id` and
  // `caller_name` synchronized across `MessagesPage` and `VideoCallModal`.
  socket.on('video_call_incoming', (payload: any) => {
    if (!payload || !payload.caller_id) return;
    pushVideoSignal({
      from_user_id: String(payload.caller_id),
      to_user_id: String(userId ?? ''),
      call_id: payload.call_id,
      caller_name: payload.caller_name,
      signal: { type: 'ringing' },
      timestamp: payload.started_at || new Date().toISOString(),
    });
  });

  // `PUT /api/video/:callId/status` emits `video_call_status` with `{ call_id, status, updated_by }`
  // so remote rejections/hangups close the peer's ringing dialog immediately even if a `bye` packet dropped.
  socket.on('video_call_status', (payload: any) => {
    if (!payload || !payload.updated_by) return;
    if (payload.status === 'rejected' || payload.status === 'ended' || payload.status === 'missed') {
      pushVideoSignal({
        from_user_id: String(payload.updated_by),
        to_user_id: String(userId ?? ''),
        call_id: payload.call_id,
        signal: { type: payload.status === 'rejected' ? 'rejected' : 'bye' },
        timestamp: new Date().toISOString(),
      });
    }
  });
}

function detachListeners(socket: Socket) {
  socket.removeAllListeners();
  _listenersAttached = false;
}

export function useSocketLogic(options: { autoConnect?: boolean } = {}) {
  const { user, isAuthenticated, token } = useAuth();
  const [connected, setConnected] = useState(() => _socket?.connected ?? false);
  const [reconnectAttempts, setReconnectAttempts] = useState(0);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => [..._chatMessages]);

  const [typingIndicators, setTypingIndicators] = useState<TypingIndicator[]>(() => [..._typingIndicators]);
  const [videoSignals, setVideoSignals] = useState<any[]>(() => [..._videoSignals]);
  const [eventAttendeesLocations, setEventAttendeesLocations] = useState<Record<string, {userId: number, lat: number, lng: number, timestamp: Date}>>(() => ({..._eventAttendeesLocations}));
  const mountedRef = useRef(true);

  // Register setters so singleton can update all instances
  useEffect(() => {
    mountedRef.current = true;
    _connectedSetters.add(setConnected);
    _reconnectAttemptsSetters.add(setReconnectAttempts);
    _chatMessageSetters.add(setChatMessages);
    _typingSetters.add(setTypingIndicators);
    _videoSignalSetters.add(setVideoSignals);
    _eventAttendeesSetters.add(setEventAttendeesLocations);
    return () => {
      mountedRef.current = false;
      _connectedSetters.delete(setConnected);
      _reconnectAttemptsSetters.delete(setReconnectAttempts);
      _chatMessageSetters.delete(setChatMessages);
      _typingSetters.delete(setTypingIndicators);
      _videoSignalSetters.delete(setVideoSignals);
      _eventAttendeesSetters.delete(setEventAttendeesLocations);
    };
  }, []);

  const connect = useCallback(() => {
    if (_socket || !token) return;

    const socketUrl = process.env.NEXT_PUBLIC_WS_URL || process.env.NEXT_PUBLIC_API_URL?.replace(/\/api$/, '') || 'http://127.0.0.1:4003';

    _socket = io(socketUrl, {
      auth: { token },
      transports: ['websocket'],
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 30000,
      timeout: 10000,
    });

    attachListeners(_socket, user?.id?.toString());
  }, [token, user?.id]);

  const disconnect = useCallback(() => {
    _connectionCount = Math.max(0, _connectionCount - 1);
    if (_connectionCount === 0 && _socket) {
      detachListeners(_socket);
      _socket.disconnect();
      _socket = null;
    }
  }, []);

  const sendChatMessage = useCallback((receiverId: string, content: string) => {
    if (_socket) {
      _socket.emit('send_message', {
        receiverId: parseInt(receiverId),
        content,
        // R1: the socket send path never told the server the payload was
        // ciphertext, so stored rows claimed is_encrypted=false. The
        // envelope shape is the witness the client has; the server now
        // persists it (history + previews read the flag).
        is_encrypted: looksLikeCiphertext(content),
      });

      // Optimistic update
      const optimisticMsg: ChatMessage = {
        id: `temp-${Date.now()}`,
        from_user_id: String(user?.id),
        to_user_id: receiverId,
        content,
        timestamp: new Date().toISOString(),
        status: 'sending',
        is_encrypted: looksLikeCiphertext(content),
      };
      _chatMessages.push(optimisticMsg);
      const snapshot = [..._chatMessages];
      _chatMessageSetters.forEach(s => s(snapshot));
    }
  }, [user?.id]);

  // R1: load persisted history for a thread into the singleton store.
  // This store is the thread view's ONLY source (live socket events +
  // optimistic sends); without this load, a page reload emptied every
  // thread ("No messages yet") even though GET /messages/:id returns the
  // full history. Mapping/merging live in lib/chat-history (pinned).
  const loadConversationHistory = useCallback(async (recipientId: string) => {
    try {
      const res: any = await api.get(`/messages/${recipientId}`);
      const rows = res?.messages || res?.data || [];
      const mapped = (Array.isArray(rows) ? rows : []).map(mapHistoryMessage);
      const merged = mergeChatMessages(_chatMessages, mapped);
      _chatMessages.length = 0;
      _chatMessages.push(...merged);
      const snapshot = [..._chatMessages];
      _chatMessageSetters.forEach(s => s(snapshot));
      return mapped;
    } catch (err) {
      console.error('Failed to load conversation history:', err);
      return [];
    }
  }, []);

  const sendTypingIndicator = useCallback((receiverId: string) => {
    if (_socket) {
      _socket.emit('typing', {
        receiverId: parseInt(receiverId),
      });
    }
  }, []);

  const joinEventRoom = useCallback((eventId: number) => {
    if (_socket) {
      _socket.emit('join_event', { eventId });
    }
  }, []);

  const joinChatroom = useCallback((roomId: string) => {
    if (_socket) {
      _socket.emit('join_room', roomId);
    }
  }, []);

  const leaveChatroom = useCallback((roomId: string) => {
    if (_socket) {
      _socket.emit('leave_room', roomId);
    }
  }, []);

  const sendRoomMessage = useCallback((roomId: string, content: string) => {
    if (_socket) {
      _socket.emit('send_room_message', { roomId, content });
    }
  }, []);

  const leaveEventRoom = useCallback((eventId: number) => {
    if (_socket) {
      _socket.emit('leave_event', { eventId });
    }
  }, []);

  const broadcastLocation = useCallback((eventId: number, lat: number, lng: number) => {
    if (_socket) {
      _socket.emit('update_location', { eventId, lat, lng });
    }
  }, []);

  const sendVideoSignal = useCallback(async (recipientId: string, signal: any, callId?: number) => {
    try {
      await api.post('/video/signal', {
        recipient_id: recipientId,
        signal,
        ...(callId !== undefined ? { call_id: callId } : {}),
      });
    } catch {
      if (_socket?.connected) {
        _socket.emit('video_signal', {
          recipient_id: recipientId,
          signal,
          ...(callId !== undefined ? { call_id: callId } : {}),
        });
      }
    }
  }, []);

  useEffect(() => {
    if (options.autoConnect && isAuthenticated) {
      _connectionCount++;
      connect();
    }
    return () => {
      if (options.autoConnect) {
        disconnect();
      }
    };
  }, [options.autoConnect, isAuthenticated, connect, disconnect]);

  return {
    connected,
    reconnectAttempts,
    chatMessages,
    typingIndicators,
    videoSignals,
    sendChatMessage,
    loadConversationHistory,
    sendTypingIndicator,
    sendVideoSignal,
    joinEventRoom,
    leaveEventRoom,
    joinChatroom,
    leaveChatroom,
    sendRoomMessage,
    broadcastLocation,
    eventAttendeesLocations,
    connect,
    disconnect,
  };
}
