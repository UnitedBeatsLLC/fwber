import io
p = r'C:\Users\hyper\workspace\fwber\fwber-backend-ts\src\routes\matches.ts'
b = open(p, 'rb').read()
print('CRLF' if b'\r\n' in b else 'LF', 'tabs' if b'\t' in b else 'no-tabs')
t = b.decode('utf-8', errors='replace')
i = t.find('    const data = entries')
print('idx', i)
print(repr(t[i:i+320]))
j = t.find('router.get([\'/established\'')
print('established', j)
