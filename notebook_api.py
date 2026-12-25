"""Typed, versioned operations for humans, local agents and MCP clients.

The browser and these operations commit the same document. Every change is applied
to a private copy, then atomically committed only if the revision still matches.
"""
import copy
import datetime as dt
import hashlib
import html
from html.parser import HTMLParser
import json
import math
import re
import time
from urllib.parse import urlsplit
import uuid

READS = {'workspace_info', 'list_pages', 'search_notes', 'get_page', 'list_databases', 'query_database'}
GUARDED = {'update_page', 'edit_block', 'remove_block', 'replace_text', 'update_record','update_table',
           'trash_page', 'restore_page', 'batch', 'add_property','create_view','update_view','reorder_blocks'}
TEXT_BLOCKS = {'text', 'h1', 'h2', 'h3', 'todo', 'bullet', 'number', 'toggle', 'quote', 'callout', 'code'}
TYPES = ('text', 'number', 'select', 'multi', 'status', 'date', 'check', 'url', 'email',
         'phone', 'file', 'relation', 'created', 'updated', 'id', 'formula', 'rollup')
READ_ONLY = {'formula', 'rollup', 'created', 'updated', 'id'}
RESERVED = {'__proto__', 'prototype', 'constructor'}
COLORS = ['green', 'blue', 'purple', 'yellow', 'orange', 'pink', 'gray', 'red', 'brown']
S = {'type': 'string'}
B = {'type': 'boolean'}
I = {'type': 'integer', 'minimum': 0}
O = {'type': 'object'}
IDENT = {**S, 'minLength': 1, 'maxLength': 120}
PAGE = {'page_id': IDENT}
DB = {'database_id': IDENT}
BLOCK = {**PAGE, 'block_id': IDENT}
PAGE_INFO = {'title': S, 'icon': {**S, 'maxLength': 24}, 'parent_id': {**S, 'description': 'Empty for root.'}}
PAGINATION = {'offset': I, 'limit': {**I, 'minimum': 1, 'maximum': 200}}
COLUMN = {'type': 'object', 'required': ['name', 'type'], 'additionalProperties': False, 'properties': {
    'name': {**S, 'minLength': 1}, 'type': {**S, 'enum': list(TYPES)}, 'options': {'type': 'array', 'items': S},
    'target': {**S, 'description': 'Database ID for a relation.'},
    'formula': {**S, 'maxLength':2000, 'description':'Formula expression, evaluated by the web app.'},
    'relation': {**S,'description':'For rollup, relation column name or ID in this database.'},
    'property': {**S,'description':'For rollup, target column name or ID in the related database.'},
    'aggregation':{**S,'enum':['all','uniqueValues','count','empty','filled','unique','percent','percentEmpty',
                              'checked','unchecked','percentChecked','sum','avg','median','min','max','range','earliest','latest']}}}
NO_VALUE={'checked','unchecked','empty','notEmpty','thisWeek','thisMonth','lastMonth','last7','next7'}
VIEW_OPTIONS={
    'name':{**S,'minLength':1},
    'layout':{**S,'enum':['table','board','list','gallery','calendar','timeline','chart','form']},
    'group_by':{**S,'description':'Property name or ID, empty string clears grouping.'},
    'date_column':{**S,'description':'Date property for timeline or calendar.'},
    'hidden':{'type':'array','items':IDENT,'description':'Hidden property names or IDs. The title stays visible.'},
    'peek':{**S,'enum':['side','center','full']},
    'wrap_all':B,
    'subitems':{**S,'enum':['nested','flat','parents','children']},
    'logic':{**S,'enum':['and','or']},
    'filters':{'type':'array','maxItems':100,'items':{
        'type':'object','required':['property','op'],'additionalProperties':False,'properties':{
            'property':IDENT,'op':{**S,'enum':['eq','neq','contains','excludes','starts','ends','gt','gte','lt','lte']+sorted(NO_VALUE)},
            'value':{**S,'description':'Text, number as text, date in YYYY-MM-DD, today, tomorrow, yesterday or related page ID.'}}}},
    'sorts':{'type':'array','maxItems':50,'items':{
        'type':'object','required':['property'],'additionalProperties':False,'properties':{'property':IDENT,'desc':B}}},
    'chart':{**S,'enum':['bar','column','line','donut']},
    'chart_value':{**S,'description':'Numeric property to sum. Empty string counts rows.'}
}
RECORD_FIELDS = {'title': S, 'properties': {**O, 'description': 'Map column names or IDs to values. Use arrays for multi or relation, boolean for check, YYYY-MM-DD for date.'},
                 'parent_record_id':{**S,'description':'Optional parent record ID in the same database. Empty string moves a sub-item to the top level.'}}
SPEC = {
    'workspace_info': ('Read the current revision, name and counts.', {}, []),
    'list_pages': ('List pages, optionally filtering by parent or including rows and trashed pages.',
                   {'parent_id': S, 'include_rows': B, 'trash': B, **PAGINATION}, []),
    'search_notes': ('Find text in page titles, blocks, table cells, filenames and properties. Returns IDs and excerpts.',
                     {'query': S, 'include_rows': B, **PAGINATION}, ['query']),
    'get_page': ('Read a page by ID, including Markdown, typed blocks with stable IDs and record properties.',
                 {**PAGE, 'format': {**S, 'enum': ['both', 'markdown', 'blocks']}, **PAGINATION}, ['page_id']),
    'list_databases': ('List database IDs, property schemas, and view IDs. Set include_settings to return the full source view definitions.',
                       {'page_id': IDENT,'include_settings':B, **PAGINATION}, []),
    'query_database': ('Read records in source order. Match exact property values and/or search text. Formula definitions are in list_databases.',
                       {**DB, 'where': O, 'query': S, **PAGINATION}, ['database_id']),
    'create_page': ('Create a note with optional Markdown, parent and icon.', {**PAGE_INFO, 'markdown': S}, ['title']),
    'update_page': ('Rename, change the icon, or move a page. Omitting a field preserves its value.', {**PAGE, **PAGE_INFO}, ['page_id']),
    'append_markdown': ('Append Markdown or insert it after a specific block. Does not replace the current page.',
                        {**PAGE, 'markdown': S, 'after_block_id': IDENT}, ['page_id', 'markdown']),
    'edit_block': ('Update one text block, heading or task. text is plain text. Set checked to toggle a task.',
                   {**BLOCK, 'text': S, 'checked': B, 'type': {**S, 'enum': sorted(TEXT_BLOCKS)}}, ['page_id','block_id']),
    'reorder_blocks': ('Reorder existing top-level blocks without changing their contents. Supply every block ID once. Nested groups move with their parent.',
                       {**PAGE,'block_ids':{'type':'array','items':IDENT,'minItems':1}},['page_id','block_ids']),
    'update_table': ('Edit existing simple table cells by zero-based row and column. Append rows as arrays of plain text.',
                     {**BLOCK, 'cells':{'type':'array','items':{'type':'object','properties':{
                         'row':I,'column':I,'text':S},'required':['row','column','text'],'additionalProperties':False}},
                      'append_rows':{'type':'array','items':{'type':'array','items':S}},
                      'merges':{'type':'array','maxItems':5000,'description':'Replace merged ranges. Zero-based inclusive. Keep only the top-left cell filled. Use [] to unmerge all.',
                                'items':{'type':'object','required':['top','left','bottom','right'],'additionalProperties':False,
                                         'properties':{'top':I,'left':I,'bottom':I,'right':I}}},
                      'header':B,'first_column':B}, ['page_id','block_id']),
    'replace_text': ('Replace an exact, unique text fragment in a text block. Existing formatting is preserved. Use all=true for multiple matches.',
                     {**PAGE, 'block_id': IDENT, 'old': {**S, 'minLength': 1}, 'new': S, 'all': B}, ['page_id','old','new']),
    'remove_block': ('Remove a block and its nested contents. Only unreferenced owned subpages and databases go to Trash. Use trash_page for a page itself.',
                     BLOCK, ['page_id','block_id']),
    'trash_page': ('Move a page or row to Trash. Descendants are hidden. No permanent deletion.', PAGE, ['page_id']),
    'restore_page': ('Restore a page or row from Trash, including any trashed ancestors.', PAGE, ['page_id']),
    'create_database': ('Create an inline database on a page, or a full database at root when page_id is omitted.',
                        {'page_id': IDENT, 'title': S, 'title_column': S, 'columns': {'type':'array','items':COLUMN}}, ['title']),
    'add_property': ('Add a column to an unlocked database.', {**DB, 'column': COLUMN}, ['database_id','column']),
    'create_view': ('Add a view to a source database. Properties accept names or IDs. Does not copy rows.',
                    {**DB,**VIEW_OPTIONS},['database_id','name','layout']),
    'update_view': ('Configure a source database view. Unspecified settings are preserved. Supplied filters, sorts and hidden lists replace their prior lists.',
                    {**DB,'view_id':IDENT,**VIEW_OPTIONS},['database_id','view_id']),
    'create_record': ('Add a row to a database, optionally with a Markdown body.',
                      {**DB, **RECORD_FIELDS, 'markdown': S}, ['database_id','title']),
    'update_record': ('Edit only supplied properties of a database page. Null clears a property.',
                      {**PAGE, **RECORD_FIELDS}, ['page_id']),
    'attach_asset': ('Attach a previously uploaded asset as a block or to a Files property. No filesystem access.',
                     {**PAGE,'asset_id':IDENT,'filename':S,'caption':S,'property':S}, ['page_id','asset_id','filename']),
    'batch': ('Commit mutations in one revision or cancel all. Each operation is {tool,arguments}. A value {"$from":"0.id"} refers to a field of an earlier result.',
              {'operations': {'type':'array','minItems':1,'maxItems':200,'items':{
                  'type':'object','additionalProperties':False,'required':['tool','arguments'],
                  'properties':{'tool':S,'arguments':O}}}}, ['operations'])
}


def tools(read_only=False):
    result = []
    for name, (description, props, required) in SPEC.items():
        read = name in READS
        if read_only and not read:
            continue
        props = dict(props)
        required = list(required)
        if not read:
            props.update(if_revision={**I, 'description':'Read the current revision first. Outdated writes return a conflict.'},
                         dry_run={**B, 'description':'Preview without saving.'},
                         request_id={**S,'minLength':1,'maxLength':128,'description':'Optional idempotency key for safe retries.'})
            if name in GUARDED:
                required.append('if_revision')
        result.append({'name': name, 'description': description, 'inputSchema': {
            'type': 'object', 'additionalProperties':False, 'properties': props, 'required': required},
            'annotations': {'readOnlyHint': read, 'destructiveHint':name in GUARDED, 'openWorldHint':False,
                            'idempotentHint':read}})
    return result


TOOL_MAP = {tool['name']: tool for tool in tools()}


def openapi():
    paths={}
    for entry in tools():
        path='/api/v1/tools/'+entry['name']
        paths[path]={'post':{
            'operationId':entry['name'],'description':entry['description'],
            'parameters':[{'name':'X-Boundless','in':'header','required':True,
                           'schema':{'type':'string','enum':['1'],'default':'1'}}],
            'requestBody':{'required':True,'content':{'application/json':{'schema':entry['inputSchema']}}},
            'responses':{'200':{'description':'Workspace revision and result','content':{'application/json':{'schema':O}}},
                         '409':{'description':'Revision or idempotency conflict'},
                         '422':{'description':'Incorrect arguments'},
                         '423':{'description':'Page or database is locked'}}}}
    return {'openapi':'3.1.0','info':{'title':'Boundless (loopback)','version':'1.4.0'},
            'servers':[{'url':'http://127.0.0.1:18644'}],'paths':paths}


class APIError(Exception):
    def __init__(self, message, status=422, code='invalid_arguments', **details):
        super().__init__(message)
        self.status = status
        self.payload = {'error':code, 'message':message, **details}


def require(condition, message, status=422, code='invalid_arguments', **details):
    if not condition:
        raise APIError(message, status, code, **details)


def check_schema(data, schema, key='arguments'):
    kind = schema['type']
    expected = {'string':str, 'boolean':bool, 'integer':int, 'object':dict, 'array':list}[kind]
    require(type(data) is expected, key+' must be '+kind)
    if 'enum' in schema:
        require(data in schema['enum'], key+' must be one of '+', '.join(schema['enum']))
    if kind == 'object':
        props = schema.get('properties', {})
        for name in schema.get('required', []):
            require(name in data, key+'.'+name+' is required')
        for name, value in data.items():
            require(name not in RESERVED, 'Reserved property name')
            if schema.get('additionalProperties') is False:
                require(name in props, 'Unknown field '+key+'.'+name)
            if name in props:
                check_schema(value, props[name], key+'.'+name)
    elif kind=='array':
        require(schema.get('minItems', 0) <= len(data) <= schema.get('maxItems', 100000), key+' has invalid size')
        for i, entry in enumerate(data):
            check_schema(entry,schema['items'],key+'['+str(i)+']')
    elif kind=='integer':
        require(schema.get('minimum',0) <= data <= schema.get('maximum', 2**53-1), key+' is out of range')
    elif kind=='string':
        require(schema.get('minLength',0) <= len(data) <= schema.get('maxLength', 32000000), key+' has invalid length')


def new_id():
    return uuid.uuid4().hex


def timestamp():
    return int(time.time()*1000)


def escape(text):
    return html.escape(text, quote=True).replace('\r\n','\n').replace('\n','<br>')


class TextExtractor(HTMLParser):
    def __init__(self, markdown=False):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.markdown = markdown
        self.urls = []
        self.markers = {'strong':'**','b':'**','i':'*','em':'*','s':'~~','del':'~~','strike':'~~','code':'`'}

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag=='br':
            self.parts.append('\n')
        elif self.markdown:
            if tag=='a':
                self.urls.append(dict(attrs).get('href',''))
                self.parts.append('[')
            elif tag in self.markers:
                self.parts.append(self.markers[tag])

    def handle_endtag(self, tag):
        if self.markdown:
            if tag=='a' and self.urls:
                self.parts.append(']('+self.urls.pop()+')')
            elif tag in self.markers:
                self.parts.append(self.markers[tag])


def text_of(value, markdown=False):
    if not value:
        return ''
    parser=TextExtractor(markdown)
    parser.feed(value)
    parser.close()
    return ''.join(parser.parts)


def inline(text):
    # Match only on the original text. No raw HTML or scripts from Markdown.
    markers = re.compile(r'`([^`\n]+)`|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?://[^\s)<>]+)\)')
    result = []
    end=0
    for match in markers.finditer(text):
        result.append(escape(text[end:match.start()]))
        if match[5]:
            result.append('<a href="'+escape(match[6])+'" target="_blank" rel="noopener noreferrer">'+escape(match[5])+'</a>')
        else:
            for i,tag in enumerate(('code','strong','s','em'),1):
                if match[i] is not None:
                    result.append('<'+tag+'>'+escape(match[i])+'</'+tag+'>')
                    break
        end=match.end()
    result.append(escape(text[end:]))
    return ''.join(result)


def make_block(kind='text', content='', **fields):
    return {'id':new_id(), 'type':kind, 'html':content, **fields}


def markdown_blocks(markdown):
    lines=markdown.splitlines()
    blocks=[]
    i=0
    while i<len(lines):
        original=lines[i].expandtabs(2)
        line=original.lstrip()
        depth=min(8,(len(original)-len(line))//2)
        i+=1
        if line.startswith('```'):
            body=[]
            while i<len(lines) and not lines[i].strip().startswith('```'):
                body.append(lines[i])
                i+=1
            i+=1
            blocks.append(make_block('code',escape('\n'.join(body)),language=line[3:].strip() or 'Plain text',depth=depth))
            continue
        if line.startswith('|') and i<len(lines) and re.fullmatch(r'\s*\|[ :|\-]+\|\s*',lines[i]):
            rows=[line]
            i+=1
            while i<len(lines) and lines[i].lstrip().startswith('|'):
                rows.append(lines[i])
                i+=1
            cells=[[inline(c.strip()) for c in x.strip().strip('|').split('|')] for x in rows]
            size=max(map(len,cells))
            for vals in cells:
                vals.extend(['']*(size-len(vals)))
            blocks.append(make_block('table',cells=cells,widths=[160]*size,header=True,first=False))
            continue
        task=re.match(r'^(?:[-*+] )?\[([ xX])\]\s*',line)
        heading=re.match(r'^(#{1,6})\s+',line)
        numbered=re.match(r'^\d+[.)]\s+',line)
        kind='text'
        extra={}
        if task:
            kind='todo'
            extra['checked']=task[1].lower()=='x'
            line=line[task.end():]
        elif heading:
            kind='h'+str(min(3,len(heading[1])))
            line=line[heading.end():]
        elif numbered:
            kind='number'
            line=line[numbered.end():]
        elif line[:2] in ('- ','* ','+ '):
            kind='bullet'
            line=line[2:]
        elif line.startswith('>'):
            kind='quote'
            line=line[1:].lstrip()
        elif re.fullmatch(r'-{3,}|\*{3,}',line):
            kind='divider'
            line=''
        blocks.append(make_block(kind,inline(line),depth=depth,**extra))
    return blocks


def make_page(title='',parent=None,icon='',markdown='',**extra):
    now=timestamp()
    return dict(id=new_id(), parent=parent, title=title, icon=icon, created=now, updated=now,
                blocks=markdown_blocks(markdown) or [make_block()], props={}, **extra)


def new_doc():
    return dict(schema=1,name='无界笔记',home=None,pages={},dbs={},favorites=[])


def page_hidden(doc,page):
    seen=set()
    while page:
        if page.get('trash') or page['id'] in seen:
            return True
        seen.add(page['id'])
        page=doc['pages'].get(page.get('parent'))
    return False


def page_meta(page):
    out={k:page.get(k) for k in ('id','title','icon','created','updated')}
    out.update(parent_id=page.get('parent'), database_id=page.get('db'), trashed=bool(page.get('trash')),
               locked=bool(page.get('locked')), path='#/'+page['id'])
    return out


def get_page(doc,pid,write=False,include_trash=False):
    p=doc['pages'].get(pid)
    require(p and (include_trash or not page_hidden(doc,p)), 'Page not found',404,'not_found')
    if write:
        require(not p.get('locked'), 'Page is locked',423,'locked')
        if p.get('db'):
            db=doc['dbs'].get(p['db'])
            require(db and not doc['pages'][db['page']].get('locked'),'Database page is locked',423,'locked')
    return p


def get_db(doc,did,structure=False):
    db=doc['dbs'].get(did)
    require(db and not db.get('trash') and db.get('page') in doc['pages']
            and not page_hidden(doc,doc['pages'][db['page']]),'Database not found',404,'not_found')
    if structure:
        require(not db.get('locked') and not doc['pages'][db['page']].get('locked'),'Database is locked',423,'locked')
    return db


def get_col(db,key):
    matches=[c for c in db['columns'] if c['id']==key] or [c for c in db['columns'] if c['name']==key]
    require(len(matches)==1,'Unknown or ambiguous property '+key)
    return matches[0]


def record_props(db,p):
    values={}
    for c in db['columns']:
        kind=c['type']
        if kind=='title':
            value=p['title']
        elif kind in ('created','updated'):
            value=p[kind]
        elif kind=='id':
            value=(c.get('prefix','')+'-' if c.get('prefix') else '')+str(p.get('num',''))
        elif kind in ('rollup','formula'):
            continue
        else:
            value=p.get('props',{}).get(c['id'],False if kind=='check' else None)
        values[c['name']]=value
    return values


def block_meta(doc,b):
    out={'id':b['id'],'type':b['type'],'text':text_of(b.get('html'))}
    for name in ('checked','depth','columns','side','language','caption','media','alt','emoji','url','name','page','db','linked','closed'):
        if name in b:
            out[name]=b[name]
    if b['type']=='table':
        out['cells']=[[text_of(v) for v in r] for r in b['cells']]
        out.update(merges=b.get('merges',[]),header=bool(b.get('header')),first_column=bool(b.get('first')))
    if b['type']=='database' and b.get('db') in doc['dbs']:
        out.update(database_id=b['db'],title=doc['dbs'][b['db']]['title'])
    if b['type'] in ('page','link'):
        out['text']=doc['pages'].get(b.get('page'),{}).get('title','')
    return out


def block_md(doc,b):
    kind=b['type']
    text=text_of(b.get('html'),True)
    prefix={'h1':'# ','h2':'## ','h3':'### ','quote':'> ','bullet':'- ','number':'1. ',
            'callout':'> '+b.get('emoji','💡')+' ','toggle':'- ','divider':'---',
            'todo':'- [x] ' if b.get('checked') else '- [ ] '}.get(kind,'')
    if kind=='code':
        return '```'+b.get('language','')+'\n'+text_of(b.get('html'))+'\n```'
    if kind=='table':
        data=['| '+' | '.join(text_of(x,True).replace('|','\\|').replace('\n','<br>') for x in cells)+' |' for cells in b['cells']]
        data.insert(1,'| '+' | '.join(['---']*len(b['cells'][0]))+' |')
        return '\n'.join(data)
    if kind in ('page','link'):
        return '['+doc['pages'].get(b['page'],{}).get('title','')+'](#/'+b['page']+')'
    if kind=='database':
        return '[Database: '+doc['dbs'].get(b['db'],{}).get('title','')+'](boundless:database/'+b['db']+')'
    if kind=='bookmark':
        return '['+b.get('name','')+']('+b.get('url','')+')'
    if b.get('media'):
        m=b['media']
        return ('!' if kind=='image' else '')+'['+(b.get('caption') or m.get('name',''))+']('+(m.get('url') or '/api/assets/'+m.get('asset',''))+')'
    return '  '*min(8,b.get('depth',0))+prefix+text


def document_text(doc,p):
    fields=[p['title']]
    for b in p['blocks']:
        fields.extend([block_md(doc,b),b.get('caption',''),(b.get('media') or {}).get('name','')])
    if p.get('db') in doc['dbs']:
        fields.append(json.dumps(record_props(doc['dbs'][p['db']],p),ensure_ascii=False))
    return '\n'.join(x for x in fields if x)


def slice_results(items,args):
    offset=args.get('offset',0)
    end=offset+args.get('limit',50)
    return {'results':items[offset:end], 'total':len(items), 'next_offset':end if len(items)>end else None}

def read_note(doc,name,args):
    if name=='workspace_info':
        return {'name':'无界笔记' if doc['name']=='墨页' else doc['name'],'homepage':doc.get('home'),
                'page_count':sum(not p.get('db') and not page_hidden(doc,p) for p in doc['pages'].values()),
                'record_count':sum(bool(p.get('db')) and not p.get('template') and not page_hidden(doc,p) for p in doc['pages'].values()),
                'database_count':sum(not d.get('trash') and not page_hidden(doc,doc['pages'].get(d.get('page'))) for d in doc['dbs'].values())}
    if name=='get_page':
        p=get_page(doc,args['page_id'])
        result=page_meta(p)
        if p.get('db') in doc['dbs']:
            result['properties']=record_props(doc['dbs'][p['db']],p)
        opts={'limit':200,**args}
        blocks=slice_results(p['blocks'],opts)
        result.update(total_blocks=blocks['total'],next_offset=blocks['next_offset'])
        if args.get('format')!='markdown':
            result['blocks']=[block_meta(doc,b) for b in blocks['results']]
        if args.get('format')!='blocks':
            result['markdown']='\n'.join(block_md(doc,b) for b in blocks['results'])
        return result
    if name in ('list_pages','search_notes'):
        query=args.get('query','').strip().casefold()
        results=[]
        for p in doc['pages'].values():
            if p.get('template') or p.get('db') and not args.get('include_rows',name=='search_notes'):
                continue
            if args.get('trash',False):
                if not p.get('trash'):
                    continue
            elif page_hidden(doc,p):
                continue
            if 'parent_id' in args and (p.get('parent') or '')!=args['parent_id']:
                continue
            meta=page_meta(p)
            if query:
                text=document_text(doc,p)
                at=text.casefold().find(query)
                if at<0:
                    continue
                meta['excerpt']=text[max(0,at-48):at+len(query)+100]
            results.append(meta)
        results.sort(key=lambda r:(query not in r['title'].casefold(),-r['updated']))
        return slice_results(results,args)
    if name=='list_databases':
        out=[]
        for db in doc['dbs'].values():
            p=doc['pages'].get(db['page'])
            if not p or db.get('trash') or page_hidden(doc,p) or ('page_id' in args and p['id']!=args['page_id']):
                continue
            views=[v if args.get('include_settings') else {k:v[k] for k in ('id','name','layout')}
                   for b in p['blocks'] if b.get('db')==db['id'] and not b.get('linked') for v in b.get('views',[])]
            out.append({'id':db['id'],'title':db['title'],'page_id':p['id'],'columns':db['columns'],'views':views,
                        'locked':bool(db.get('locked')),'subitems':bool(db.get('subitems')),
                        'rows':sum(not page_hidden(doc,doc['pages'].get(i)) for i in db['order'])})
        return slice_results(out,args)
    if name=='query_database':
        db=get_db(doc,args['database_id'])
        filters=[(get_col(db,k),v) for k,v in args.get('where',{}).items()]
        require(all(c['type'] not in ('formula','rollup') for c,_ in filters),'Computed columns are evaluated in the browser')
        query=args.get('query','').strip().casefold()
        results=[]
        for pid in db['order']:
            p=doc['pages'].get(pid)
            if not p or page_hidden(doc,p) or p.get('template'):
                continue
            props=record_props(db,p)
            if any((v not in props[c['name']] if isinstance(props[c['name']],list) and not isinstance(v,list)
                    else props[c['name']]!=v) for c,v in filters):
                continue
            if query and query not in document_text(doc,p).casefold():
                continue
            results.append({**page_meta(p),'properties':props})
        return slice_results(results,args)
    raise APIError('Unknown read operation',404,'unknown_tool')


def build_col(doc,db,definition):
    name=definition['name'].strip()
    require(name and name not in RESERVED and not any(c['name']==name for c in db['columns']),'Property name already used or empty')
    t=definition['type']
    col={'id':new_id(),'name':name,'type':t,'width':{'text':210,'url':245,'date':180,'check':110}.get(t,150),'options':[]}
    if t=='relation':
        target=get_db(doc,definition.get('target'))
        col['target']=target['id']
    if t=='formula':
        expr=definition.get('formula','').strip()
        require(expr,'A formula column needs a formula expression')
        col['formula']=expr
    if t=='rollup':
        rel=get_col(db,definition.get('relation',''))
        require(rel['type']=='relation','The rollup needs a relation property')
        dest=get_db(doc,rel.get('target'))
        prop=get_col(dest,definition.get('property',''))
        col.update(rel=rel['id'],prop=prop['id'],aggregation=definition.get('aggregation','count'))
    if t in ('select','multi','status'):
        choices=definition.get('options') or (['未开始','进行中','已完成'] if t=='status' else [])
        for i,x in enumerate(dict.fromkeys(choices)):
            if x:
                col['options'].append({'name':x,'color':(['gray','blue','green']+COLORS)[i%3] if t=='status' else COLORS[i%len(COLORS)]})
    db['columns'].append(col)
    return col


def parse_value(doc,db,c,value):
    t=c['type']
    require(t not in READ_ONLY,'Property '+c['name']+' is read-only')
    if value is None:
        return None
    if t=='number':
        require(type(value) in (float,int) and abs(value)<1e308,'Expected a finite number')
    elif t=='check':
        require(type(value) is bool,'Expected true or false')
    elif t=='date':
        if type(value) is dict:
            require(set(value)=={'start','end'},'Use a date string or {start,end}')
            parts=[value['start'],value['end']]
        else:
            parts=[value]
        for s in parts:
            require(isinstance(s,str) and re.fullmatch(r'\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?',s),'Use YYYY-MM-DD or YYYY-MM-DDTHH:mm')
            try:
                dt.datetime.fromisoformat(s)
            except ValueError as exc:
                raise APIError('Invalid date') from exc
        require(len(parts)==1 or parts[0]<=parts[1],'End date must not precede start')
    elif t in ('select','status','multi'):
        choices=value if t=='multi' else [value]
        require(isinstance(choices,list) and all(isinstance(s,str) and s for s in choices),'Invalid option(s) for '+c['name'])
        for s in choices:
            if not any(x['name']==s for x in c['options']):
                require(not db.get('locked'),'Cannot add options to a locked database',423,'locked')
                c['options'].append({'name':s,'color':COLORS[len(c['options'])%len(COLORS)]})
        if t=='multi':
            value=list(dict.fromkeys(choices))
    elif t=='relation':
        require(isinstance(value,list) and all(isinstance(i,str) for i in value),'Use an array of page IDs for a relation')
        value=list(dict.fromkeys(value))
        require(not c.get('single') or len(value)<=1,'Only one related page is allowed')
        for pid in value:
            require(get_page(doc,pid).get('db')==c.get('target'),'Related record belongs to the wrong database')
    elif t=='file':
        require(value==[],'Use attach_asset for files')
    else:
        require(isinstance(value,str),'Expected text for '+c['name'])
        if t=='url' and value:
            require(urlsplit(value).scheme in ('https','http') and urlsplit(value).netloc,'Use an HTTP(S) URL')
    return value


def write_props(doc,db,p,props):
    for key,raw in props.items():
        c=get_col(db,key)
        v=parse_value(doc,db,c,raw)
        if c['type']=='title':
            p['title']=v or ''
            continue
        if c['type']=='relation' and c.get('mirror'):
            other_key=c['mirror']
            for pid in set(p['props'].get(c['id'],[])+(v or [])):
                if pid not in doc['pages']:
                    continue
                other=doc['pages'][pid]
                require(not other.get('locked'),'Related page is locked',423,'locked')
                previous=other['props'].get(other_key,[])
                related=[i for i in previous if i!=p['id']]
                if pid in (v or []):
                    related.append(p['id'])
                other['props'][other_key]=related
                other['updated']=timestamp()
        if v is None or v==[] or v=='':
            p['props'].pop(c['id'],None)
        else:
            p['props'][c['id']]=v


def find_block(p,bid):
    for i,b in enumerate(p['blocks']):
        if b['id']==bid:
            return i,b
    raise APIError('Block not found',404,'not_found')


def add_blocks(page,blocks,after=None):
    entries=page['blocks']
    if after:
        index=find_block(page,after)[0]+1
    else:
        index=len(entries)
        if index and entries[-1]['type']=='text' and not entries[-1].get('html') and not entries[-1].get('columns'):
            entries.pop()
            index-=1
    entries[index:index]=blocks
    page['updated']=timestamp()


def move_page(doc,p,pid):
    require(not p.get('db'),'A record belongs to its database')
    if pid:
        parent=get_page(doc,pid,write=True)
        require(not parent.get('database'),'Use create_record for a database')
        check=parent
        while check:
            require(check['id']!=p['id'],'A page cannot be its own ancestor')
            check=doc['pages'].get(check.get('parent'))
    old=doc['pages'].get(p.get('parent'))
    if old:
        require(not old.get('locked'),'Parent page is locked',423,'locked')
        old['blocks']=[b for b in old['blocks'] if not (b['type']=='page' and b.get('page')==p['id'])] or [make_block()]
        old['updated']=timestamp()
    if pid:
        add_blocks(parent,[make_block('page',page=p['id'])])
    p['parent']=pid or None


def replace_text(p,a):
    matches=[]
    for b in p['blocks']:
        if b['type'] not in TEXT_BLOCKS or ('block_id' in a and b['id']!=a['block_id']):
            continue
        pieces=re.split(r'(<[^>]*>)',b['html'])
        count=0
        for i in range(0,len(pieces),2):
            raw=html.unescape(pieces[i])
            if a['old'] in raw:
                count+=raw.count(a['old'])
                pieces[i]=escape(raw.replace(a['old'],a['new']))
        if count:
            matches.append((b,count,''.join(pieces)))
    count=sum(item[1] for item in matches)
    require(count,'Exact text not found inside a single formatting span',404,'not_found')
    require(count==1 or a.get('all'),'Multiple matches. Specify block_id or all=true.',409,'ambiguous_match',count=count)
    for b,_,content in matches:
        b['html']=content
    return {'replacements':count,'block_ids':[b['id'] for b,_,_ in matches]}


def resolve_refs(value,results):
    if isinstance(value,list):
        return [resolve_refs(x,results) for x in value]
    if not isinstance(value,dict):
        return value
    if set(value)=={'$from'}:
        key=value['$from']
        require(isinstance(key,str) and re.fullmatch(r'\d{1,3}\.(id|database_id|block_id|page_id|view_id)',key),
                'Use $from in the form 0.id or 0.database_id')
        index,field=key.split('.')
        require(int(index)<len(results) and results[int(index)].get(field),'Unknown result reference '+key)
        return results[int(index)][field]
    return {k:resolve_refs(v,results) for k,v in value.items()}


def configure_view(doc,a,create):
    db=get_db(doc,a['database_id'],structure=True)
    page=doc['pages'][db['page']]
    source=next((b for b in page['blocks'] if b.get('db')==db['id'] and not b.get('linked')),None)
    require(source,'Source database view not found',404,'not_found')
    views=source['views']
    if create:
        v=dict(id=new_id(),name='',layout='table',filters=[],sorts=[],hidden=[],widths={},wrap={},calc={})
        views.append(v)
    else:
        v=next((view for view in views if view['id']==a['view_id']),None)
        require(v,'Source view not found',404,'not_found')
        require(set(VIEW_OPTIONS).intersection(a),'No view changes supplied')
    if 'name' in a:
        title=a['name'].strip()
        require(title and not any(other is not v and other['name']==title for other in views),'View name is empty or in use')
        v['name']=title
    for key in ('layout','peek','logic','chart'):
        if key in a:
            v[key]=a[key]
    if 'subitems' in a:
        db['subitems']=True
        v['subitems']=a['subitems']
    if 'wrap_all' in a:
        v.update(wrapAll=a['wrap_all'],wrap={})
    if 'group_by' in a:
        prop=a['group_by']
        if prop:
            col=get_col(db,prop)
            require(col['type']!='file','Cannot group by files')
            v['group']=col['id']
        else:
            v.pop('group',None)
    if v['layout'] in ('board','chart') and not v.get('group') and 'group_by' not in a:
        group=next((c for c in db['columns'] if c['type'] in ('status','select','multi','check','person')),None)
        if not group and v['layout']=='chart' and db['columns']:
            group=db['columns'][0]
        if group:
            v['group']=group['id']
    if 'date_column' in a:
        col=get_col(db,a['date_column'])
        require(col['type']=='date','Expected a date property')
        v['date']=col['id']
    if v['layout'] in ('calendar','timeline') and not v.get('date'):
        date=next((c for c in db['columns'] if c['type']=='date'),None)
        require(date,'Calendar and timeline need a date property')
        v['date']=date['id']
    if 'chart_value' in a:
        value=a['chart_value']
        if value:
            col=get_col(db,value)
            require(col['type'] in ('number','rollup','formula'),'Expected a numeric property')
            v['chartValue']=col['id']
        else:
            v.pop('chartValue',None)
    if 'hidden' in a:
        hidden=[get_col(db,key)['id'] for key in a['hidden']]
        require('title' not in hidden,'Cannot hide the title column')
        v['hidden']=list(dict.fromkeys(hidden))
    if 'sorts' in a:
        v['sorts']=[dict(col=get_col(db,rule['property'])['id'],desc=rule.get('desc',False)) for rule in a['sorts']]
    if 'filters' in a:
        filters=[]
        for rule in a['filters']:
            col=get_col(db,rule['property'])
            kind,op,value=col['type'],rule['op'],rule.get('value','')
            require(op in NO_VALUE or value,'Expected a filter value')
            if op in ('checked','unchecked'):
                require(kind=='check','Select a checkbox for checked/unchecked')
            if op in ('thisWeek','thisMonth','lastMonth','last7','next7'):
                require(kind in ('date','created','updated'),'Select a date property for relative dates')
            if op not in NO_VALUE:
                if kind=='number':
                    try:
                        require(math.isfinite(float(value)),'Expected a finite filter value')
                    except ValueError as exc:
                        raise APIError('Use a number formatted as text for numeric filters') from exc
                if kind=='relation':
                    require(get_page(doc,value).get('db')==col.get('target'),'Expected a related page ID')
                if kind in ('date','created','updated') and value not in ('today','yesterday','tomorrow'):
                    parse_value(doc,db,{'type':'date','name':'date'},value)
                    value=value[:10]
            filters.append(dict(col=col['id'],op=op,value=value if op not in NO_VALUE else ''))
        v['filters']=filters
    page['updated']=timestamp()
    return {'database_id':db['id'],'page_id':page['id'],'block_id':source['id'],'view_id':v['id'],
            'path':'#/'+page['id']+'?block='+source['id']+'&view='+v['id'],'view':copy.deepcopy(v)}


def parent_record(doc,db,p,parent_id):
    require(not db.get('locked'),'Database is locked',423,'locked')
    if not parent_id:
        p['parent']=db['page']
        return
    parent=get_page(doc,parent_id,write=True)
    require(parent.get('db')==db['id'] and not parent.get('template'),'Parent must be a row in the same database')
    cursor=parent
    visited=set()
    while cursor:
        require(cursor['id']!=p['id'] and cursor['id'] not in visited,'Circular record hierarchy')
        visited.add(cursor['id'])
        cursor=doc['pages'].get(cursor.get('parent'))
    p['parent']=parent_id
    db['subitems']=True


def reorder_blocks(p,ids):
    original=p['blocks']
    by_id={b['id']:b for b in original}
    require(len(ids)==len(by_id)==len(original) and set(ids)==set(by_id),'Supply each block ID exactly once')
    positions={key:i for i,key in enumerate(ids)}
    for previous,b in zip(original,original[1:]):
        grouped=b.get('depth',0)>0 or b.get('columns') and b.get('columns')==previous.get('columns')
        if grouped:
            require(positions[b['id']]==positions[previous['id']]+1,
                    'Keep indented and side-by-side groups together in their original order')
    p['blocks']=[by_id[bid] for bid in ids]


def referenced_nodes(pages,dbs,candidate_pages,candidate_dbs,pins=()):
    """Find live paths into a deletion set. Exclude links inside the removed block run."""
    if not candidate_pages and not candidate_dbs:
        return set()
    edges={}
    def owner(pid):
        seen=set()
        while isinstance(pid,str) and pid in pages and pid not in seen:
            seen.add(pid)
            p=pages[pid]
            if p.get('trash'):return False
            if pid in candidate_pages:return ('page',pid)
            if p.get('db') in candidate_dbs:return ('database',p['db'])
            pid=p.get('parent')
        return None

    def ref(src,dst):
        if dst and src!=dst and src is not False:
            edges.setdefault(src,set()).add(dst)

    def database(key):
        if not isinstance(key,str):return None
        if key in candidate_dbs:return ('database',key)
        return owner(dbs.get(key,{}).get('page'))

    def links(src,value):
        if isinstance(value,str):
            for m in re.finditer(r"""(?:#/|data-ref\s*=\s*["'])([a-zA-Z0-9_-]+)""",value):
                ref(src,owner(m[1]))
        elif isinstance(value,list):
            for part in value:links(src,part)

    for pid in pins:ref(None,owner(pid))
    for pid,p in pages.items():
        source=owner(pid)
        if source is False:continue
        for b in p['blocks']:
            if b.get('page'):ref(source,owner(b['page']))
            if b.get('db'):ref(source,database(b['db']))
            for k in ('html','cells','url','href'):links(source,b.get(k))
        if p.get('db'):
            for col in dbs.get(p['db'],{}).get('columns',[]):
                v=p['props'].get(col['id'])
                if col.get('type')=='relation' and isinstance(v,list):
                    for target in v:
                        if isinstance(target,str):ref(source,owner(target))
                else:links(source,v)
    for did,d in dbs.items():
        if d.get('trash'):continue
        for c in d['columns']:
            if c['type']=='relation' and c.get('target'):ref(database(did),database(c['target']))
    live=set()
    pending=[None]
    while pending:
        for dst in edges.get(pending.pop(),()):
            if dst not in live:
                live.add(dst)
                pending.append(dst)
    return live


def remove_tree(doc,p,index,stamp):
    entries=p['blocks']
    root=entries[index]
    require(root['type'] not in ('page','database'),'Cannot remove a page or database block')
    end=index+1
    while end<len(entries) and entries[end].get('depth',0)>root.get('depth',0):
        end+=1
    run=entries[index:end]
    del entries[index:end]
    if not entries:entries.append(make_block())
    pages,dbs=doc['pages'],doc['dbs']
    children={b['page'] for b in run if b['type']=='page' and not b.get('linked') and pages.get(b['page'],{}).get('parent')==p['id']}
    sources={b['db']:b for b in run if b['type']=='database' and not b.get('linked') and dbs.get(b['db'],{}).get('page')==p['id']}
    kept=referenced_nodes(pages,dbs,children,sources,[doc.get('home'),*doc.get('favorites',[])])
    remaining={b['page'] for b in entries if b['type']=='page' and b.get('page')}
    for key in children:
        if ('page',key) in kept:
            if key not in remaining and not pages[key].get('trash'):
                get_page(doc,key,write=True)['parent']=None
        elif not pages[key].get('trash'):
            get_page(doc,key,write=True).update(trash=stamp,removedAt=index)
    for key,source in sources.items():
        if ('database',key) in kept:continue
        d=get_db(doc,key,structure=True)
        rows=[k for k in d['order']+d['templates'] if k in pages and not pages[k].get('trash')]
        d.update(trash=stamp,removed=dict(block=source,index=index,rows=rows))
        for k in rows:pages[k]['trash']=stamp
    return {'removed_block_id':root['id'],'removed_blocks':len(run)}


def write_note(doc,name,a,store):
    if name=='batch':
        results=[]
        for i,operation in enumerate(a['operations']):
            tool=operation['tool']
            require(tool in SPEC and tool not in READS and tool!='batch','Invalid batch operation '+tool)
            _,fields,required=SPEC[tool]
            try:
                args=resolve_refs(operation['arguments'],results)
                check_schema(args,{'type':'object','properties':fields,'required':required,'additionalProperties':False})
                results.append(write_note(doc,tool,args,store))
            except APIError as exc:
                exc.payload['failed_index']=i
                raise
        return {'results':results}
    now=timestamp()
    if name=='create_page':
        p=make_page(title=a['title'],icon=a.get('icon',''),markdown=a.get('markdown',''))
        doc['pages'][p['id']]=p
        if a.get('parent_id'):
            move_page(doc,p,a['parent_id'])
        if not doc.get('home'):
            doc['home']=p['id']
        return page_meta(p)
    if name=='create_database':
        if a.get('page_id'):
            p=get_page(doc,a['page_id'],write=True)
            require(not p.get('database'),'Select a note for an inline database')
        else:
            p=make_page(a['title'],database=True,full=True)
            doc['pages'][p['id']]=p
            if not doc.get('home'):
                doc['home']=p['id']
        db=dict(id=new_id(),page=p['id'],title=a['title'],order=[],seq=0,templates=[],columns=[
            dict(id='title',type='title',name=a.get('title_column') or '名称',width=280,options=[])])
        doc['dbs'][db['id']]=db
        for c in a.get('columns',[]):
            build_col(doc,db,c)
        view=dict(id=new_id(),name='表格',layout='table',filters=[],sorts=[],hidden=[],widths={},wrap={},calc={})
        b=make_block('database',db=db['id'],views=[view])
        add_blocks(p,[b])
        return {'database_id':db['id'],'page_id':p['id'],'block_id':b['id'],'view_id':view['id'],'columns':db['columns']}
    if name in ('create_view','update_view'):
        return configure_view(doc,a,name=='create_view')
    if name=='add_property':
        db=get_db(doc,a['database_id'],structure=True)
        c=build_col(doc,db,a['column'])
        doc['pages'][db['page']]['updated']=now
        return {'database_id':db['id'],'column':c}
    if name=='create_record':
        db=get_db(doc,a['database_id'])
        parent=get_page(doc,db['page'],write=True)
        db['seq']+=1
        p=make_page(a['title'],parent=parent['id'],markdown=a.get('markdown',''),db=db['id'],num=db['seq'])
        doc['pages'][p['id']]=p
        db['order'].append(p['id'])
        if 'parent_record_id' in a:
            parent_record(doc,db,p,a['parent_record_id'])
        for c in db['columns']:
            if c['type']=='status' and c['options']:
                p['props'][c['id']]=c['options'][0]['name']
        write_props(doc,db,p,a.get('properties',{}))
        parent['updated']=now
        return {**page_meta(p),'properties':record_props(db,p)}
    p=get_page(doc,a['page_id'],write=True,include_trash=name=='restore_page')
    result={}
    if name=='update_page':
        require(set(PAGE_INFO).intersection(a),'Specify title, icon, or parent_id')
        if 'title' in a:
            p['title']=a['title']
            if p.get('database'):
                db=get_db(doc,p['blocks'][0]['db'],structure=True)
                db['title']=a['title']
        if 'icon' in a:
            p['icon']=a['icon']
        if 'parent_id' in a:
            move_page(doc,p,a['parent_id'])
    elif name=='trash_page':
        p['trash']=now
    elif name=='restore_page':
        require(not doc['dbs'].get(p.get('db'),{}).get('trash'),'Restore the database from Trash in the web app first.')
        parent=p
        while parent:
            if parent.get('trash'):
                require(not parent.get('locked'),'Ancestor is locked',423,'locked')
                parent.pop('trash')
            parent=doc['pages'].get(parent.get('parent'))
    elif name=='update_record':
        db=get_db(doc,p.get('db'))
        require('title' in a or a.get('properties') or 'parent_record_id' in a,'Specify title, properties or parent_record_id')
        if 'parent_record_id' in a:
            parent_record(doc,db,p,a['parent_record_id'])
        if 'title' in a:
            p['title']=a['title']
        write_props(doc,db,p,a.get('properties',{}))
        result['properties']=record_props(db,p)
    elif name=='append_markdown':
        require(not p.get('database'),'Use create_record for a database')
        blocks=markdown_blocks(a['markdown'])
        require(blocks,'Markdown is empty')
        add_blocks(p,blocks,a.get('after_block_id'))
        result['block_ids']=[b['id'] for b in blocks]
    elif name=='reorder_blocks':
        reorder_blocks(p,a['block_ids'])
        result['block_ids']=a['block_ids']
    elif name=='update_table':
        _,b=find_block(p,a['block_id'])
        require(b['type']=='table','The target must be a simple table, not a database')
        require(a.get('cells') or a.get('append_rows') or 'header' in a or 'first_column' in a or 'merges' in a,'No cell changes')
        cells=b['cells']
        size=len(cells[0])
        for entry in a.get('cells',[]):
            x,y=entry['column'],entry['row']
            require(x<size and y<len(cells),'Cell is outside the table')
            cells[y][x]=escape(entry['text'])
        for line in a.get('append_rows',[]):
            require(len(line)<=size,'Row has more values than columns')
            cells.append([escape(text) for text in line]+['']*(size-len(line)))
        if 'header' in a:
            b['header']=a['header']
        if 'first_column' in a:
            b['first']=a['first_column']
        if 'merges' in a or b.get('merges'):
            taken=set()
            for rect in a.get('merges',b.get('merges',[])):
                top,left,bottom,right=(rect[k] for k in ('top','left','bottom','right'))
                require(top<=bottom<len(cells) and left<=right<size and (top,left)!=(bottom,right),'Invalid merged range')
                for y in range(top,bottom+1):
                    for x in range(left,right+1):
                        require((y,x) not in taken,'Merged ranges overlap')
                        require((y,x)==(top,left) or not text_of(cells[y][x]),'Clear covered cells explicitly, or unmerge first.')
                        taken.add((y,x))
            if 'merges' in a:
                b['merges']=a['merges']
        result.update(rows=len(cells),columns=size,block_id=b['id'])
    elif name in ('edit_block','remove_block'):
        i,b=find_block(p,a['block_id'])
        if name=='edit_block':
            require(b['type'] in TEXT_BLOCKS,'Only textual blocks can be edited with edit_block')
            require(any(k in a for k in ('type','text','checked')),'Specify text, type or checked')
            if 'type' in a:
                b['type']=a['type']
            if 'text' in a:
                b['html']=escape(a['text'])
            if 'checked' in a:
                require(b['type']=='todo','Only a task can be checked')
                b['checked']=a['checked']
            result['block']=block_meta(doc,b)
        else:
            result=remove_tree(doc,p,i,now)
    elif name=='replace_text':
        result=replace_text(p,a)
    elif name=='attach_asset':
        key=a['asset_id']
        require(re.fullmatch('[a-f0-9]{64}',key),'Invalid asset ID')
        meta=store.asset(key)
        require(meta,'Upload asset first',404,'not_found')
        mime,size=meta
        filename=a['filename'].split('/')[-1].split('\\')[-1]
        require(filename and len(filename)<=255,'Invalid filename')
        m={'asset':key,'name':filename,'mime':mime,'size':size}
        if a.get('property'):
            c=get_col(get_db(doc,p.get('db')),a['property'])
            require(c['type']=='file','Property must be Files & media')
            p['props'].setdefault(c['id'],[]).append(m)
        else:
            require(not p.get('database'),'Attach files to a record, not a database')
            kind=mime.split('/')[0]
            b=make_block(kind if kind in ('image','video','audio') else 'file',media=m,caption=a.get('caption',''))
            add_blocks(p,[b])
            result['block_id']=b['id']
    else:
        raise APIError('Unknown operation',404,'unknown_tool')
    p['updated']=now
    return {**page_meta(p),**result}

def operation(store, name, args, max_document):
    require(name in TOOL_MAP, 'Unknown tool',404,'unknown_tool')
    check_schema(args,TOOL_MAP[name]['inputSchema'])
    request_id=args.get('request_id')
    def receipt():
        item=store.receipt(request_id)
        if item is not None:
            require(item[0]==fingerprint,'This request_id was already used with different arguments.',409,'idempotency_conflict')
            return {**json.loads(item[1]),'replayed':True}
        return None
    if request_id and not args.get('dry_run'):
        fingerprint=hashlib.sha256(json.dumps([name,args],sort_keys=True,allow_nan=False).encode()).hexdigest()
        previous=receipt()
        if previous is not None:
            return previous
    head=json.loads(store.read())
    rev,doc=head['rev'],head['doc'] or new_doc()
    if name in READS:
        return {'revision':rev,**read_note(doc,name,args)}
    require(args.get('if_revision',rev)==rev,'Read the page again before applying this change.',409,'revision_conflict',revision=rev)
    result=write_note(doc,name,args,store)
    if max_document:
        size=len(json.dumps(doc,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode())
        require(size+1024<max_document,'Workspace metadata is too large',413,'document_limit')
    if args.get('dry_run'):
        return {'revision':rev,'dry_run':True,'preview':result}
    response={'revision':rev+1,**result}
    memo=(request_id,fingerprint,response) if request_id else None
    label='API · '+name+(' · '+str(result['title']) if result.get('title') else '')
    saved,actual=store.write(rev,doc,label,memo)
    if not saved and request_id:
        previous=receipt()
        if previous is not None:
            return previous
    require(saved,'Another editor saved a new version. Read again.',409,'revision_conflict',revision=actual)
    response['revision']=actual
    return response
