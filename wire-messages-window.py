import sys

p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\app\messages\page.tsx'
b = open(p, 'rb').read()
E = '\r\n' if b'\r\n' in b else '\n'
t = b.decode('utf-8')

def must_replace(text, old, new, label):
    n = text.count(old)
    if n != 1:
        print('FAIL', label, 'count=', n)
        sys.exit(1)
    return text.replace(old, new, 1)

# 1. import the window helper
t = must_replace(
    t,
    'import { getConversations, type Conversation } from "@/lib/api/messages";',
    'import { getConversations, type Conversation } from "@/lib/api/messages";' + E
    + 'import { matchWindow } from "@/lib/match-window";',
    'import matchWindow',
)

# 2. conversation row: show the first-move window label instead of a bare
#    "No messages yet" when the window is running or lapsed.
old_preview = E.join([
    '													<p className="text-sm text-muted-foreground truncate">',
    '														{conversation.last_message?.content ||',
    '															"No messages yet"}',
    '													</p>',
])
new_preview = E.join([
    '													<p className="text-sm text-muted-foreground truncate">',
    '														{conversation.last_message?.content ||',
    '															(() => {',
    '																const w = matchWindow({',
    '																	createdAt: conversation.created_at,',
    '																	hasMessages: Boolean(conversation.last_message),',
    '																});',
    '																return w.label ?? "No messages yet";',
    '															})()}',
    '													</p>',
])
t = must_replace(t, old_preview, new_preview, 'conversation row window label')

# 3. RealTimeChat gets the lapsed state so the composer is gone, not merely gated.
old_chat = E.join([
    '										<RealTimeChat',
    '										recipientId={String(selectedConversation.other_user?.id)}',
])
new_chat = E.join([
    '										<RealTimeChat',
    '										recipientId={String(selectedConversation.other_user?.id)}',
    '										matchExpired={matchWindow({',
    '											createdAt: selectedConversation.created_at,',
    '											hasMessages: Boolean(selectedConversation.last_message),',
    '										}).state === "expired"}',
])
t = must_replace(t, old_chat, new_chat, 'RealTimeChat matchExpired prop')

open(p, 'wb').write(t.encode('utf-8'))
print('OK app/messages/page.tsx window label + expired prop')
