import io
p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\app\recommendations\page.tsx'
b = open(p, 'rb').read()
print('CRLF' if b'\r\n' in b else 'LF')
print('tabs' if b'\t' in b else 'no-tabs')
t = b.decode('utf-8')
i = t.find('  const feedbackMutation')
print(repr(t[i:i+120]))
j = t.find('          <Card className="border-border dark:border-border bg-card dark:dark:border-border dark:bg-background">\n            <CardHeader>\n              <CardTitle className="text-lg text-foreground dark:text-foreground">Context</CardTitle>')
print('ctx-anchor', j)
k = t.find('          <div className="flex flex-wrap gap-3">\n            {TAB_CONFIG.map')
print('tabs-anchor', k)
