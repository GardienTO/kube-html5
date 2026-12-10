# Après export.py : contrôle des noms de zones (accents cassés, noms techniques) : python noms.py [dossier, par défaut out]
import sys
import json, re, collections
z = json.load(open((sys.argv[1] if len(sys.argv) > 1 else 'out') + '/zones.json', encoding='utf-8'))
moji = re.compile('Ã.|Â.|â€')
junk = re.compile(r'\\x[0-9a-fA-F]{2}|\\\\|[\x00-\x1f]')
m = [e for e in z if moji.search(e[2] + ' ' + e[4])]
j = [e for e in z if junk.search(e[2])]
print(len(z), 'zones ; accents cassés :', len(m), '; noms techniques :', len(j))
for e in m[:10]: print('  accent :', repr(e[2]), '|', repr(e[4][:70]))
print('  propriétaires des noms techniques :', collections.Counter(e[3] for e in j).most_common(5))
