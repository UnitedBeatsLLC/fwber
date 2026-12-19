p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\components\RealTimeChat.tsx'
t = open(p, 'rb').read().decode('utf-8')
needle = '\ttheirGender,'
start = 0
while True:
    i = t.find(needle, start)
    if i < 0:
        break
    print(i, repr(t[max(0, i-60):i+60]))
    start = i + 1
