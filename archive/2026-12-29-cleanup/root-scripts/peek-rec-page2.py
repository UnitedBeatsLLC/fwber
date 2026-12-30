import io
p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\app\recommendations\page.tsx'
b = open(p, 'rb').read()
t = b.decode('utf-8')
EOL = '\r\n'

a1 = t.find('  const feedbackMutation = useRecommendationFeedback();')
print('a1', a1)
print(repr(t[a1:a1+80]))

# context card end / tabs start
a2 = t.find('  useRecommendationCache,')
print('a2 import hook', a2)
print(repr(t[a2:a2+60]))

a3 = t.find("import type { FeedItem")
print('a3 type import', a3)

a4 = t.find('      await feedbackMutation.mutateAsync({')
print('a4 mutate', a4)
print(repr(t[a4:a4+180]))

# find the Context card close followed by the tabs flex div
needle = '          </Card>' + EOL + EOL + '          <div className="flex flex-wrap gap-3">' + EOL + '            {TAB_CONFIG.map'
a5 = t.find(needle)
print('a5 ctx-end', a5)
if a5 < 0:
    # show surroundings of TAB_CONFIG.map in the return
    a5b = t.find('{TAB_CONFIG.map')
    print('TAB_CONFIG.map at', a5b)
    print(repr(t[a5b-260:a5b+80]))
