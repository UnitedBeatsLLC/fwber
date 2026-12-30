import io
p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\lib\hooks\use-recommendations.ts'
b = open(p, 'rb').read()
print('CRLF' if b'\r\n' in b else 'LF', 'tabs' if b'\t' in b else 'no-tabs')
t = b.decode('utf-8')
i = t.find('export function useRecommendationMetrics')
print('idx', i)
print(repr(t[i:i+320]))
