import sys

p = r'C:\Users\hyper\workspace\fwber\fwber-frontend\components\RealTimeChat.tsx'
b = open(p, 'rb').read()
E = '\r\n' if b'\r\n' in b else '\n'
t = b.decode('utf-8')

def must_replace(text, old, new, label):
    n = text.count(old)
    if n != 1:
        print('FAIL', label, 'count=', n)
        sys.exit(1)
    return text.replace(old, new, 1)

# 1. prop
t = must_replace(
    t,
    '\ttheirGender?: string | null;',
    E.join([
        '\ttheirGender?: string | null;',
        '\t/** First-move window lapsed (parity row 53): composer is gone, not merely gated. */',
        '\tmatchExpired?: boolean;',
    ]),
    'prop',
)

# 2. destructure (the component's props destructuring — the same token also
#    appears inside the openingMoveState call below, so anchor on `className`)
t = must_replace(
    t,
    '\ttheirGender,' + E + '\tclassName = "",',
    '\ttheirGender,' + E + '\tmatchExpired = false,' + E + '\tclassName = "",',
    'destructure',
)

# 3. expired branch wins over the opening-move gate
t = must_replace(
    t,
    '\t\t\t\t{openingMove === "waiting-for-her" ? (',
    E.join([
        '\t\t\t\t{matchExpired ? (',
        '\t\t\t\t\t<div className="relative flex items-center justify-center px-4 py-3 rounded-lg border border-white/10 bg-black/20">',
        '\t\t\t\t\t\t<div className="text-center">',
        '\t\t\t\t\t\t\t<p className="text-sm text-white/90">{MESSAGING_COPY.matchExpired}</p>',
        '\t\t\t\t\t\t\t<p className="text-xs text-white/50 mt-0.5">{MESSAGING_COPY.matchExpiredHint}</p>',
        '\t\t\t\t\t\t</div>',
        '\t\t\t\t\t</div>',
        '\t\t\t\t) : openingMove === "waiting-for-her" ? (',
    ]),
    'expired branch',
)

open(p, 'wb').write(t.encode('utf-8'))
print('OK RealTimeChat.tsx matchExpired branch')
