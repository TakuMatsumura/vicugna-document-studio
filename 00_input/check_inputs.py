"""Usage: python3 00_input/check_inputs.py [--schema]. Checks input consistency only."""
from pathlib import Path
import argparse, json, hashlib, csv, re, sys
D=Path(__file__).resolve().parent
C=D/"contracts"
E=C/"examples"
def expect(ok,reason):
    if not ok:raise ValueError(reason)
def get(path):
    return json.loads(path.read_text(encoding='utf-8'))
def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()
def hashjson(x):
    return sha(json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':')))
def main(full):
    for n in ['README.md','01_requirements.md','02_architecture.md','03_acceptance.md','04_first_task.md','backlog.csv','contracts/README.md']:
        expect((D/n).stat().st_size>0,n)
    expect(any((D/'fixtures').rglob('*')),'fixtures')
    with (D/'backlog.csv').open(encoding="utf-8-sig") as f:
        tasks=list(csv.DictReader(f))
    ids=[x['作業ID'] for x in tasks]
    expect(len(set(ids))==len(ids)>0,'duplicate task')
    prefix=ids[0][0]
    expect(set(ids)=={prefix+str(i+1).zfill(2) for i in range({'S':7,'P':5,'E':19}[prefix])},'backlog coverage')
    for i,row in enumerate(tasks):
        for dep in row["依存作業ID"].split("・"):
            if dep and dep[0]==prefix:expect(dep in ids[:i],"dependency "+dep)
    for path in D.rglob("*.json"):get(path)
    examples=[]
    case=get(E/'edit-case.json')
    doc=get(E/'DocumentView.json')
    edit=get(E/'EditIntent.json')
    examples.extend([('DocumentView',doc),('EditIntent',edit)])
    field=doc['fields'][0]
    original=case['before'].encode()
    a,b=field['startByte'],field['endByte']
    expect(doc['sourceSha256']==edit['sourceSha256']==sha(case['before']),'edit origin')
    expect(field['editable'] and field['fieldId']==edit['fieldId'] and doc['documentId']==edit['documentId'] and doc['viewId']==edit['viewId'],'edit target')
    expect(original[a:b]==field['text'].encode() and sha(field['text'])==edit['oldValueSha256'],'before')
    expect(original[:a]+edit['newValue'].encode()+original[b:]==case['after'].encode(),'after')
    for name in ['clean','findings','unverified','failed','unavailable']:
        req=get(E/(name+'.request.json'))
        res=get(E/(name+'.result.json'))
        examples.extend([('CheckRequest',req),('CheckResult',res)])
        expect(all(req[k]==res[k] for k in ("requestId","inputSetSha256","rulesSha256","contractVersion")),name)
        expect(res['status']==('failed' if name=='unavailable' else name) and req['inputSetSha256']==hashjson(req['inputs']),name)
        expect((req['rulesSha256']==hashjson(req['rules']))==(name!='failed'),'digest mismatch test')
        expect(req['inputs'][0]['sourceSha256']==sha(req['inputs'][0]['text']),name)
        for item in res["findings"]:
            loc=item["location"]
            expect(req["inputs"][0]["text"].encode()[loc["startByte"]:loc["endByte"]].decode()==req["rules"][0]["literal"],"location")
    if full:
        from jsonschema import Draft202012Validator
        for name,x in examples:
            schema=get(C/(name+'.schema.json'))
            Draft202012Validator.check_schema(schema)
            v=Draft202012Validator(schema)
            v.validate(x)
            expect(not v.is_valid({**x,'contractVersion':'unrecognized'}),'version')
    print(f'OK: {len(ids)} tasks, 1 edit, 5 check scenarios. JSON Schema validation: {"passed" if full else "not run"}.')
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--schema', action='store_true')
    main(p.parse_args().schema)
