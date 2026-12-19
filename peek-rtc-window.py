import sys
p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\components\RealTimeChat.tsx'
b = open(p, 'rb').read()
print('CRLF' if b'\r\n' in b else 'LF', 'tabs' if b'\t' in b else 'no-tabs')
t = b.decode('utf-8')

for label, needle in [
    ('prop', '\ttheirGender?: string | null;'),
    ('destructure', '\ttheirGender,'),
    ('gate', '\t\t\t\t{openingMove === "waiting-for-her" ? ('),
]:
    i = t.find(needle)
    print(label, i, repr(needle))
    if i >= 0:
        print('   ', repr(t[i:i+90]))
