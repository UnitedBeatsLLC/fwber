import sys

p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\app\premium\page.tsx'
b = open(p, 'rb').read()
E = '\r\n' if b'\r\n' in b else '\n'
t = b.decode('utf-8')

def must_replace(text, old, new, label):
    n = text.count(old)
    if n != 1:
        print('FAIL', label, 'count=', n)
        sys.exit(1)
    return text.replace(old, new, 1)

# 1. imports for the manage-subscription affordance
t = must_replace(
    t,
    "import { Check, Star, Zap, Eye, MapPin, Ghost } from 'lucide-react';",
    "import { Check, Star, Zap, Eye, MapPin, Ghost } from 'lucide-react';"
    + E + "import Link from 'next/link';"
    + E + "import { Button } from '@/components/ui/button';",
    'imports',
)

# 2. premium members get a real Manage-subscription affordance (the screen
#    used to dead-end at "Premium Active" with no path to /subscription).
old_branch = E.join([
    '{isPremium ? (',
    '                <div className="text-2xl font-bold text-green-600">Premium Active</div>',
    '              ) : (',
])
new_branch = E.join([
    '{isPremium ? (',
    '                <div className="space-y-4">',
    '                  <div className="text-2xl font-bold text-green-600">Premium Active</div>',
    '                  <p className="text-sm text-muted-foreground">',
    '                    Your Gold membership is active.',
    '                  </p>',
    '                  <Button asChild variant="outline" className="w-full">',
    '                    <Link href="/subscription">Manage subscription</Link>',
    '                  </Button>',
    '                </div>',
    '              ) : (',
])
t = must_replace(t, old_branch, new_branch, 'isPremium branch')

open(p, 'wb').write(t.encode('utf-8'))
print('OK app/premium/page.tsx manage-subscription wired')
