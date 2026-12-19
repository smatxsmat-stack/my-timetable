"""Preserve connection segments on any unknown source/policy/data change."""
import copy,difflib,hashlib,json
from fare_monitor import canonical


def substantive(value):
 return {k:v for k,v in value.items() if k not in ('status','lastVerified')}


def verify_saved(root,config):
 """Build-time integrity check, independent of the network monitor's execution."""
 approved=json.loads((root/'evidence/approved-connections.json').read_text())
 result=copy.deepcopy(config)
 for key,segment in result['segments'].items():
  ok=substantive(segment)==approved['segments'].get(key)
  for source in segment['sourceIds']:
   filename=source.replace('_pdf','.pdf').replace('_page','.html')
   ok=ok and hashlib.sha256((root/'evidence'/filename).read_bytes()).hexdigest()==approved['sourceHashes'].get(source)
  if not ok:segment['status']='review_required'
 policy=result['policy']
 if (substantive(policy)!=approved['policy'] or
     hashlib.sha256(canonical((root/'evidence/nagano-station.html').read_bytes(),'station.html')).hexdigest()!=policy['sourceSha256']):
  policy['status']='review_required'
 return result


def check(root,fetch,today,raw,errors,route_data):
 old=json.loads((root/'connections.json').read_text());candidate=copy.deepcopy(old)
 for segment in candidate['segments'].values():segment['status']='verified'
 next=verify_saved(root,candidate)
 approved=json.loads((root/'evidence/approved-connections.json').read_text())
 alerts=[];changes=[];observed={};report=root/'reports';report.mkdir(exist_ok=True)
 for key,segment in next['segments'].items():
  ok=substantive(segment)==approved['segments'].get(key)
  for source in segment['sourceIds']:
   ok=ok and source not in errors and source in raw and hashlib.sha256(raw[source]).hexdigest()==approved['sourceHashes'].get(source)
  # The old routes' status also captures changed index links and local integrity errors.
  provider='nagaden' if key in ('gondo_nagano','nagano_gondo') else 'shinano'
  ok=ok and all(r['status']=='verified' for r in route_data['routes'].values() if r['sourceIds']==[provider+'_page',provider+'_pdf'])
  if ok and segment['status']=='verified':
   segment.update(status='verified',lastVerified=today)
  else:
   segment['status']='review_required'
   alerts.append({'source':'connection:'+key,'reason':'接続用の公式時刻・運転日を検証できません。旧データを維持し、この区間を使う乗換表示を保留します。'})
 policy=next['policy']
 try:
  if substantive(policy)!=approved['policy']:raise ValueError('乗換条件が照合済み記録と不一致')
  baseline=(root/'evidence/nagano-station.html').read_bytes()
  if hashlib.sha256(canonical(baseline,'station.html')).hexdigest()!=policy['sourceSha256']:raise ValueError('乗換資料のハッシュ不一致')
  candidate=fetch(policy['url']);normalized=canonical(candidate,'station.html');digest=hashlib.sha256(normalized).hexdigest()
  observed['connection:station']={'sha256':digest,'url':policy['url'],'checkedAt':today}
  if digest!=policy['sourceSha256']:
   changes.append('connection:station');(report/'nagano-station.html').write_bytes(candidate)
   (report/'nagano-station.diff').write_text(''.join(difflib.unified_diff(baseline.decode().splitlines(True),candidate.decode().splitlines(True),fromfile='accepted',tofile='candidate')))
   raise ValueError('長野駅の乗換案内に変更。20分の条件を手動再確認してください')
  policy.update(status='verified',lastVerified=today)
 except Exception as e:
  policy['status']='review_required';alerts.append({'source':'connection:station','reason':str(e)+'。旧データを維持し、接続表示を保留します。'})
 return next,alerts,changes,observed
