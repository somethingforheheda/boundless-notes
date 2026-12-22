import concurrent.futures
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest

from boundless import Client, RequestError, Bridge, MODERN
from notebook_api import READS, SPEC
import server

ROOT=Path(__file__).resolve().parents[1]


class TestNoteAPI(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path=Path(temp.name)
        self.srv=server.make_server('private',0,self.path)
        self.thread=threading.Thread(target=self.srv.serve_forever,args=(0.02,),daemon=True)
        self.thread.start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        self.client=Client(self.srv.server_port)

    def call(self,tool,**args):
        return self.client.call(tool,args)

    def cli(self,*args,data=None):
        return subprocess.run([sys.executable,'-B',str(ROOT/'boundless.py'),'--port',str(self.srv.server_port),*args],
                              text=True,capture_output=True,input=data,timeout=10)

    def assert_api_error(self,code,tool,**args):
        with self.assertRaises(RequestError) as catch:
            self.call(tool,**args)
        self.assertEqual(code,catch.exception.result['error'])

    def test_crud_markdown_and_formatting(self):
        self.assertEqual(self.call('workspace_info')['revision'],0)
        note=self.call('create_page',title='初试',icon='📚',markdown='## 章节\n- [ ] **测试** 任务\n1. 项目\n> 引用\n```py\nprint(1)\n```\n| A | B |\n|---|---|\n| 1 | 2 |')
        pid=note['id']
        content=self.call('get_page',page_id=pid)
        self.assertEqual(content['revision'],1)
        self.assertEqual([b['type'] for b in content['blocks']],['h2','todo','number','quote','code','table'])
        task=content['blocks'][1]
        self.assertEqual(task['text'],'测试 任务')
        self.assertEqual(content['blocks'][-1]['cells'][1],['1','2'])
        self.call('edit_block',page_id=pid,block_id=task['id'],checked=True,if_revision=1)
        self.call('replace_text',page_id=pid,old='测试',new='核对',if_revision=2)
        self.assertIn('- [x] **核对** 任务',self.call('get_page',page_id=pid)['markdown'])
        self.assert_api_error('revision_conflict','update_page',page_id=pid,title='stale',if_revision=2)
        self.call('update_page',page_id=pid,title='再试',if_revision=3)
        self.assertEqual(self.call('search_notes',query='核对')['results'][0]['title'],'再试')
        new=self.call('append_markdown',page_id=pid,markdown='新行',after_block_id=task['id'])
        self.assertEqual(self.call('get_page',page_id=pid)['blocks'][2]['text'],'新行')
        self.call('remove_block',page_id=pid,block_id=new['block_ids'][0],if_revision=5)
        self.call('trash_page',page_id=pid,if_revision=6)
        self.assertEqual(self.call('list_pages')['total'],0)
        self.assertEqual(self.call('list_pages',trash=True)['results'][0]['id'],pid)
        self.call('restore_page',page_id=pid,if_revision=7)
        self.assertEqual(self.call('list_pages')['total'],1)

    def test_merged_table_regions(self):
        pid=self.call('create_page',title='Merge',markdown='| A | B |\n|---|---|\n| 1 | 2 |')['id']
        block=self.call('get_page',page_id=pid)['blocks'][0]
        args=dict(page_id=pid,block_id=block['id'],if_revision=1,merges=[dict(top=0,left=0,bottom=0,right=1)])
        self.assert_api_error('invalid_arguments','update_table',**args)
        self.call('update_table',cells=[dict(row=0,column=1,text='')],**args)
        self.assertEqual(self.call('get_page',page_id=pid)['blocks'][0]['merges'],args['merges'])
        args.update(if_revision=2)
        self.assert_api_error('invalid_arguments','update_table',cells=[dict(row=0,column=1,text='hidden')],**args)
        args.update(merges=[])
        self.call('update_table',cells=[dict(row=0,column=1,text='restored')],**args)
        self.assertEqual(self.call('get_page',page_id=pid)['blocks'][0]['cells'][0],['A','restored'])

    def test_parent_and_invalid_actions(self):
        root=self.call('create_page',title='Root')
        child=self.call('create_page',title='Child',parent_id=root['id'])
        self.assertEqual(self.call('list_pages',parent_id=root['id'])['total'],1)
        self.assert_api_error('invalid_arguments','update_page',page_id=root['id'],parent_id=child['id'],if_revision=2)
        self.assert_api_error('invalid_arguments','trash_page',page_id=root['id'])
        self.assert_api_error('invalid_arguments','append_markdown',page_id=root['id'],markdown='bad',unknown=True)
        self.call('trash_page',page_id=root['id'],if_revision=2)
        self.assertEqual(self.call('list_pages')['total'],0)
        self.call('restore_page',page_id=child['id'],if_revision=3)
        self.assertEqual(self.call('list_pages')['total'],2)

    def test_idempotent_dry_run_batch(self):
        a=dict(title='标题',markdown='hello hello',request_id='key-1')
        test=self.call('create_page',**a,dry_run=True)
        self.assertTrue(test['dry_run'])
        self.assertEqual(self.call('list_pages')['total'],0)
        first=self.call('create_page',**a)
        pid=first['id']
        retry=self.call('create_page',**a)
        self.assertEqual(retry['id'],pid)
        self.assertTrue(retry['replayed'])
        self.assert_api_error('idempotency_conflict','create_page',title='different',request_id='key-1')
        self.assert_api_error('ambiguous_match','replace_text',page_id=pid,old='hello',new='hey',if_revision=1)
        ops=[{'tool':'update_page','arguments':dict(page_id=pid,title='Changed')},
             {'tool':'edit_block','arguments':dict(page_id=pid,block_id='missing',text='aborted')}]
        self.assert_api_error('not_found','batch',operations=ops,if_revision=1)
        self.assertEqual(self.call('get_page',page_id=pid)['title'],'标题')
        ops[1]=dict(tool='append_markdown',arguments=dict(page_id=pid,markdown='append'))
        reply=self.call('batch',operations=ops,if_revision=1)
        self.assertEqual(reply['revision'],2)
        self.assertEqual(self.call('get_page',page_id=pid)['markdown'],'hello hello\nappend')

    def test_record_types(self):
        meta=self.call('create_database',title='Library',title_column='标题',columns=[
            {'name':'分类','type':'multi','options':['A','B']},{'name':'checked','type':'check'},
            {'name':'n','type':'number'},{'name':'date','type':'date'},{'name':'status','type':'status'}])
        did=meta['database_id']
        self.call('add_property',database_id=did,column={'name':'URL','type':'url'},if_revision=1)
        r=self.call('create_record',database_id=did,title='Book',properties={'分类':['A','C'],'checked':True,'n':4.25,'date':'2026-12-20'})
        self.assertEqual(r['properties']['status'],'未开始')
        self.assertEqual(self.call('query_database',database_id=did,where={'分类':'C','checked':True})['total'],1)
        self.assert_api_error('invalid_arguments','update_record',page_id=r['id'],properties={'date':'2026-02-29'},if_revision=3)
        self.assert_api_error('invalid_arguments','update_record',page_id=r['id'],properties={'URL':'javascript:alert(2)'},if_revision=3)
        self.assert_api_error('invalid_arguments','update_record',page_id=r['id'],properties={'n':'string'},if_revision=3)
        updated=self.call('update_record',page_id=r['id'],properties={'n':0,'checked':False,'date':None},if_revision=3)
        self.assertEqual(updated['properties']['n'],0)
        self.assertIsNone(updated['properties']['date'])
        self.assertFalse(updated['properties']['checked'])
        self.assertEqual(self.call('list_databases')['results'][0]['rows'],1)
        self.assertEqual(self.call('search_notes',query='Book')['total'],1)

    def test_record_views_and_computed_properties(self):
        meta=self.call('create_database',title='Tasks',columns=[
            {'name':'完成','type':'check'},{'name':'状态','type':'status'},{'name':'日期','type':'date'},
            {'name':'估时','type':'number'},{'name':'剩余','type':'formula','formula':'if(完成, 0, 估时)'}])
        did=meta['database_id']
        args=dict(database_id=did,layout='board',name='本月未完成',group_by='状态',
                  filters=[{'property':'完成','op':'unchecked'},{'property':'日期','op':'thisMonth'}],
                  sorts=[{'property':'估时','desc':True}],hidden=['剩余'],peek='center',if_revision=1)
        preview=self.call('create_view',**args,dry_run=True)
        self.assertEqual(preview['preview']['view']['peek'],'center')
        self.assertEqual(self.call('workspace_info')['revision'],1)
        response=self.call('create_view',**args)
        vid=response['view_id']
        self.assertIn(vid,response['path'])
        self.assertEqual(response['view']['group'],meta['columns'][2]['id'])
        self.assertNotIn('filters',self.call('list_databases')['results'][0]['views'][1])
        self.assertEqual(response['view'],self.call('list_databases',include_settings=True)['results'][0]['views'][1])
        self.assert_api_error('invalid_arguments','update_view',database_id=did,view_id=vid,hidden=['title'],if_revision=2)
        self.assert_api_error('invalid_arguments','update_view',database_id=did,view_id=vid,
                              filters=[{'property':'估时','op':'gt','value':'bad'}],if_revision=2)
        self.assert_api_error('revision_conflict','update_view',database_id=did,view_id=vid,name='changed',if_revision=1)
        changed=self.call('update_view',database_id=did,view_id=vid,layout='calendar',name='日程',sorts=[],if_revision=2)
        self.assertEqual(changed['view']['date'],meta['columns'][3]['id'])
        self.assertEqual(changed['view']['filters'],response['view']['filters'])
        self.assertEqual(changed['view']['sorts'],[])
        target=self.call('create_database',title='Projects',columns=[
            {'name':'任务','type':'relation','target':did},
            {'name':'总计','type':'rollup','relation':'任务','property':'估时','aggregation':'sum'}])
        self.assertEqual(target['columns'][2]['prop'],meta['columns'][4]['id'])
        self.assertEqual(target['columns'][2]['rel'],target['columns'][1]['id'])
        self.assert_api_error('invalid_arguments','create_record',database_id=target['database_id'],title='Foo',properties={'总计':1})

    def test_subitems_and_trash_propagation(self):
        did=self.call('create_database',title='Tasks')['database_id']
        other=self.call('create_database',title='Other')['database_id']
        parent=self.call('create_record',database_id=did,title='Parent')
        child=self.call('create_record',database_id=did,title='Child',parent_record_id=parent['id'])
        self.assertEqual(child['parent_id'],parent['id'])
        self.assert_api_error('invalid_arguments','update_record',page_id=parent['id'],parent_record_id=child['id'],if_revision=4)
        self.assert_api_error('invalid_arguments','create_record',database_id=other,title='Bad',parent_record_id=parent['id'])
        self.call('trash_page',page_id=parent['id'],if_revision=4)
        self.assertEqual(self.call('query_database',database_id=did)['total'],0)
        self.assertEqual(self.call('list_databases')['results'][0]['rows'],0)
        self.call('restore_page',page_id=parent['id'],if_revision=5)
        self.assertEqual(self.call('query_database',database_id=did)['total'],2)
        result=self.call('update_record',page_id=child['id'],parent_record_id='',if_revision=6)
        self.assertEqual(result['parent_id'],parent['parent_id'])

    def test_view_batch_and_exact_block_reorder(self):
        ops=[{'tool':'create_database','arguments':{'title':'Ideas'}},
             {'tool':'update_view','arguments':{'database_id':{'$from':'0.database_id'},
                                                'view_id':{'$from':'0.view_id'},'layout':'gallery'}}]
        out=self.call('batch',operations=ops,if_revision=0)
        self.assertEqual(out['results'][1]['view']['layout'],'gallery')
        pid=self.call('create_page',title='Plan',markdown='# First\n- Test\n# Second')['id']
        blocks=self.call('get_page',page_id=pid)['blocks']
        ids=[b['id'] for b in blocks]
        self.assertEqual(len(ids),3)
        self.assert_api_error('invalid_arguments','reorder_blocks',page_id=pid,block_ids=ids[:2],if_revision=2)
        self.assert_api_error('invalid_arguments','reorder_blocks',page_id=pid,block_ids=[ids[0]]*3,if_revision=2)
        self.call('reorder_blocks',page_id=pid,block_ids=ids[::-1],if_revision=2)
        self.assertEqual(self.call('get_page',page_id=pid)['blocks'],blocks[::-1])
        self.assertEqual(self.call('list_pages',include_rows=True)['total'],2)
        doc=json.loads(self.srv.store.read())['doc']
        self.assertTrue(server.validate(doc))

    def test_mcp_legacy_and_modern(self):
        messages=[
            {'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25','capabilities':{},'clientInfo':{'name':'test','version':'1'}}},
            {'jsonrpc':'2.0','method':'notifications/initialized'},
            {'jsonrpc':'2.0','id':2,'method':'tools/list'},
            {'jsonrpc':'2.0','id':3,'method':'tools/call','params':{'name':'create_page','arguments':{'title':'created via MCP'}}},
            {'jsonrpc':'2.0','id':4,'method':'tools/call','params':{'name':'list_pages'}},
            {'jsonrpc':'2.0','id':5,'method':'tools/call','params':{'name':'trash_page','arguments':{'page_id':'wrong'}}},
        ]
        reply=self.cli('mcp',data='\n'.join(json.dumps(msg) for msg in messages)+'\n')
        self.assertEqual(reply.returncode,0,reply.stderr)
        out=[json.loads(s)['result'] for s in reply.stdout.splitlines()]
        self.assertEqual(len(out),5)
        self.assertEqual(out[0]['protocolVersion'],'2025-11-25')
        self.assertEqual(len(out[1]['tools']),len(SPEC))
        self.assertEqual(out[3]['structuredContent']['results'][0]['title'],'created via MCP')
        self.assertTrue(out[4]['isError'])
        m=Bridge(Client(self.srv.server_port,True))
        def req(method,version=MODERN,**args):
            return m.dispatch(dict(jsonrpc='2.0',id='test',method=method,params=dict(_meta={
                'io.modelcontextprotocol/protocolVersion':version,
                'io.modelcontextprotocol/clientCapabilities':{}},**args)))
        for method in ('server/discover','tools/list'):
            result=req(method)['result']
            self.assertEqual(result['resultType'],'complete')
            self.assertEqual(result['ttlMs'],0)
            self.assertEqual(result['cacheScope'],'private')
        self.assertEqual(req('server/discover','2030-09-09')['error']['code'],-32022)
        self.assertEqual({tool['name'] for tool in req('tools/list')['result']['tools']},READS)
        self.assertEqual(req('tools/call',name='create_page',arguments={'title':'never'})['error']['code'],-32602)
        self.assertIn('io.modelcontextprotocol/serverInfo',req('tools/list')['result']['_meta'])
        self.assertEqual(req('tools/call',name='list_pages')['result']['structuredContent']['total'],1)

    def test_cli_upload(self):
        note=self.call('create_page',title='CLI')
        fixture=self.path/'fixture.mp4'
        fixture.write_bytes(b'video fixture')
        out=self.cli('attach',note['id'],str(fixture),'--caption','demo')
        self.assertEqual(out.returncode,0,out.stderr)
        b=self.call('get_page',page_id=note['id'])['blocks'][0]
        self.assertEqual(b['type'],'video')
        self.assertEqual(b['media']['asset'],hashlib.sha256(fixture.read_bytes()).hexdigest())
        self.assertEqual(b['caption'],'demo')
        self.assertEqual(self.cli('trash',note['id']).returncode,1)
        self.assertIn('demo',self.cli('get',note['id'],'--markdown').stdout)

    def test_cli_resumes_unfinished_browser_transfer(self):
        part=server.PART
        chunks=[b'X'*part,b'Y'*part,b'Z'*37]
        data=b''.join(chunks)
        fingerprint=hashlib.sha256(b''.join(hashlib.sha256(d).digest() for d in chunks)).hexdigest()
        path=self.path/'large.mp4'
        path.write_bytes(data)
        self.srv.store.partial(fingerprint,0,len(data),chunks[0],'video/mp4')
        # Simulate an interrupted disk write in the middle of the next part.
        with (self.srv.store.parts/(fingerprint+'.part')).open('ab') as f:
            f.write(chunks[1][:321])
        starts=[]
        send=self.client.request
        def trace(method,url,*args,**kwargs):
            if method=='PUT':
                starts.append(args[-1])
            return send(method,url,*args,**kwargs)
        self.client.request=trace
        key=self.client.upload(path)
        self.assertEqual(key,hashlib.sha256(data).hexdigest())
        self.assertEqual(len(starts),2)
        self.assertEqual(starts[0],'bytes %d-%d/%d'%(part,2*part-1,len(data)))
        self.assertEqual(self.client.upload(path),key)
        self.assertEqual(len(starts),2)
        self.assertEqual(self.srv.store.asset(key),('video/mp4',len(data)))
        self.assertEqual(self.cli('databases','--settings').returncode,0)

    def test_race_retries(self):
        def write(_):
            return self.call('create_page',title='same request',request_id='concurrent')
        with concurrent.futures.ThreadPoolExecutor(5) as pool:
            replies=list(pool.map(write,range(5)))
        self.assertEqual(len({x['id'] for x in replies}),1)
        self.assertEqual(self.call('list_pages')['total'],1)

    def test_public_api_disabled(self):
        with server.make_server('browser',0,self.path) as public:
            thread=threading.Thread(target=public.serve_forever,args=(0.02,),daemon=True)
            thread.start()
            try:
                with self.assertRaises(RequestError):
                    Client(public.server_port).call('create_page',{'title':'Never'})
                self.assertIsNone(public.store)
            finally:
                public.shutdown()
                thread.join()
        self.assertEqual(self.call('list_pages')['total'],0)

    def test_openapi_table_and_batch_references(self):
        descriptor=self.client.request('GET','/api/v1/openapi.json')
        self.assertEqual(set(k.split('/')[-1] for k in descriptor['paths']),set(SPEC))
        results=self.call('batch',operations=[
            dict(tool='create_page',arguments={'title':'New'}),
            dict(tool='append_markdown',arguments={'page_id':{'$from':'0.id'},'markdown':'| A | B |\n|---|---|\n| a | b |'}),
            dict(tool='create_database',arguments={'page_id':{'$from':'0.id'},'title':'Tasks'}),
            dict(tool='create_record',arguments={'database_id':{'$from':'2.database_id'},'title':'First'})
        ],if_revision=0)['results']
        pid=results[0]['id']
        bid=results[1]['block_ids'][0]
        self.call('update_table',page_id=pid,block_id=bid,cells=[dict(row=1,column=0,text='编辑')],append_rows=[['多一行']],if_revision=1)
        table=self.call('get_page',page_id=pid)['blocks'][0]
        self.assertEqual(table['cells'],[['A','B'],['编辑','b'],['多一行','']])
        self.assertEqual(self.call('query_database',database_id=results[2]['database_id'])['total'],1)

    def test_injection_and_locked_page(self):
        note=self.call('create_page',title='Safe',markdown='<img onerror="a">\n<script>bad()</script> [x](javascript:alert(1))')
        doc=json.loads(self.srv.store.read())['doc']
        p=doc['pages'][note['id']]
        self.assertIn('&lt;img',p['blocks'][0]['html'])
        self.assertNotIn('href=',p['blocks'][1]['html'])
        p['locked']=True
        self.srv.store.write(1,doc,'lock')
        self.assert_api_error('locked','update_page',page_id=p['id'],title='denied',if_revision=2)
        self.assert_api_error('locked','trash_page',page_id=p['id'],if_revision=2)


if __name__=='__main__':
    unittest.main()
