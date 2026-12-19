import io
p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\app\premium\page.tsx'
b = open(p, 'rb').read()
print('CRLF' if b'\r\n' in b else 'LF', 'tabs' if b'\t' in b else 'no-tabs')
t = b.decode('utf-8')
i = t.find('{isPremium ? (')
print('idx', i)
print(repr(t[i:i+180]))
j = t.find("import { Check, Star")
print('imports', j)
print(repr(t[j:j+120]))
