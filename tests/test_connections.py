import copy,json,shutil,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
from connection_monitor import check,verify_saved
class ConnectionTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
  shutil.copytree(ROOT/'evidence',self.root/'evidence');shutil.copy(ROOT/'connections.json',self.root)
  self.data=json.loads((ROOT/'data.json').read_text())
  for r in self.data['routes'].values():r['status']='verified'
  self.original=json.loads((self.root/'connections.json').read_text())
  self.raw={key:(self.root/'evidence'/key.replace('_pdf','.pdf').replace('_page','.html')).read_bytes() for key in ['shinano_page','shinano_pdf','nagaden_page','nagaden_pdf']}
  self.station=(self.root/'evidence/nagano-station.html').read_bytes()
 def check(self,fetch=None):return check(self.root,fetch or (lambda _:self.station),'2026-12-17',self.raw,{},self.data)
 def test_unchanged_and_recovery(self):
  d,a,c,_=self.check();self.assertEqual(a,[]);self.assertEqual(c,[]);self.assertTrue(all(r['status']=='verified' for r in d['segments'].values()))
  d['policy']['status']='review_required'
  for r in d['segments'].values():r['status']='review_required'
  (self.root/'connections.json').write_text(json.dumps(d));d,a,_,_=self.check();self.assertFalse(a);self.assertEqual(d['policy']['status'],'verified');self.assertTrue(all(r['status']=='verified' for r in d['segments'].values()))
 def test_changed_pdf_preserves_every_time_and_marks_only_affected_segments(self):
  self.raw['nagaden_pdf']+=b' changed'
  for _ in range(2):
   d,a,c,_=self.check();self.assertTrue(a)
   for k,r in d['segments'].items():
    self.assertEqual(r['times'],self.original['segments'][k]['times']);self.assertEqual(r['status'],'review_required' if 'gondo' in k else 'verified')
  self.assertEqual(json.loads((self.root/'connections.json').read_text()),self.original)
 def test_changed_index_or_failed_download_blocks_connection(self):
  for source in ['shinano_page','shinano_pdf','nagaden_page','nagaden_pdf']:
   raw=self.raw.pop(source);d,a,_,_=self.check();self.assertTrue(a);self.assertTrue(any(r['status']=='review_required' for r in d['segments'].values()));self.raw[source]=raw
 def test_station_changes_preserve_20_minutes_and_generate_comparison(self):
  changed=self.station.replace('15分'.encode(),'30分'.encode());self.assertNotEqual(changed,self.station)
  d,a,c,_=self.check(lambda _:changed);self.assertTrue(a);self.assertIn('connection:station',c);self.assertEqual(d['policy']['minimumMinutes'],20);self.assertEqual(d['policy']['status'],'review_required');self.assertTrue((self.root/'reports/nagano-station.diff').exists())
 def test_station_download_failure_blocks_only_transfer_policy(self):
  def fail(_):raise OSError('offline')
  d,a,_,_=self.check(fail);self.assertTrue(a);self.assertEqual(d['policy']['status'],'review_required');self.assertTrue(all(r['status']=='verified' for r in d['segments'].values()))
 def test_tampered_segment_or_minimum_never_passes_build_or_monitor(self):
  for target in ['time','policy']:
   d=copy.deepcopy(self.original)
   if target=='time':d['segments']['gondo_nagano']['times'][0][0]='05:45'
   else:d['policy']['minimumMinutes']=1
   (self.root/'connections.json').write_text(json.dumps(d));saved=verify_saved(self.root,d);updated,a,_,_=self.check();self.assertTrue(a)
   for v in [saved,updated]:self.assertEqual(v['segments']['gondo_nagano']['status'] if target=='time' else v['policy']['status'],'review_required')
 def test_saved_pdf_corruption_cannot_be_reverified_by_good_download(self):
  p=self.root/'evidence/nagaden.pdf';p.write_bytes(p.read_bytes()+b'broken')
  d=copy.deepcopy(self.original);d['segments']['gondo_nagano']['status']='review_required';(self.root/'connections.json').write_text(json.dumps(d))
  updated,a,_,_=self.check();self.assertTrue(a);self.assertEqual(updated['segments']['gondo_nagano']['status'],'review_required')
 def test_90_nagaden_pairs_match_same_official_pdf_columns(self):
  import pdfplumber,re
  with pdfplumber.open(self.root/'evidence/nagaden.pdf') as pdf:
   for page,key in [(0,'nagano_gondo'),(1,'gondo_nagano')]:
    tables=pdf.pages[page].extract_tables();rows=[tables[0][i] for i in [2,9,16]] if page==0 else [tables[i][-1] for i in range(3)]
    actual=[]
    for row in rows:
     for cell in row[4:]:
      lines=(cell or '').splitlines()
      if len(lines)<3 or 'のんびり' in cell:continue
      a,b=(lines[0],lines[2]) if page==0 else (lines[-3],lines[-1])
      if not all(re.fullmatch(r'\d{1,2}:\d{2}',t) for t in [a,b]):continue
      actual.append([a.zfill(5),b.zfill(5)])
    self.assertEqual(actual,[t[:2] for t in self.original['segments'][key]['times']])
 def test_weekday_annotation_audit_and_short_fare(self):
  weekday={k:[t[0] for t in r['times'] if t[2]=='weekday'] for k,r in self.original['segments'].items()}
  self.assertEqual(weekday,{'sansai_nagano':['07:42','09:05'],'nagano_sansai':['07:17','07:58','08:14','10:49'],'nagano_gondo':['07:46','09:35'],'gondo_nagano':['07:47','08:41']})
  import pdfplumber
  with pdfplumber.open(ROOT/'evidence/fares/nagaden.pdf') as p:self.assertIn('長野 1.1 210',p.pages[0].extract_text())
