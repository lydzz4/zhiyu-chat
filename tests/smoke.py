from pathlib import Path
import io, json, mimetypes, secrets, zipfile, os, time
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'dist'
site='http://127.0.0.1:8176/'
api='https://mock.invalid'
key=secrets.token_hex(20)
failed_key=secrets.token_hex(20)
html_key=secrets.token_hex(20)
pending_key=secrets.token_hex(20)
held=[]
manual_id=''
sent=[]; blocked=[]; errors=[]; validated=[]
def intercept(route):
    req=route.request
    url=req.url
    if url.startswith(site):
        f=(root/(url[len(site):] or 'index.html')).resolve()
        if f.is_file() and f.is_relative_to(root):
            route.fulfill(body=f.read_bytes(),content_type={'.js':'text/javascript','.css':'text/css'}.get(f.suffix,mimetypes.guess_type(str(f))[0] or 'application/octet-stream'))
        else:route.fulfill(status=404)
        return
    cors={'Access-Control-Allow-Origin':site[:-1],'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
    if url.startswith(api+'/') and req.method=='OPTIONS':
        return route.fulfill(status=204,headers=cors)
    if url==api+'/models' and req.headers.get('authorization')=='Bearer '+pending_key:
        held.append(route)
        return
    if url==api+'/models' and req.headers.get('authorization')=='Bearer '+html_key:
        return route.fulfill(status=200,content_type='text/html',body='<html>Login</html>',headers=cors)
    if url==api+'/models' and req.headers.get('authorization')=='Bearer '+failed_key:
        return route.fulfill(status=400,json={'error':{'message':'echo '+failed_key}},headers=cors)
    if url==api+'/models' and req.headers.get('authorization')=='Bearer '+key:
        validated.append(1)
        return route.fulfill(json={'data':[]},headers=cors)
    if url==api+'/anthropic/v1/messages' and req.headers.get('x-api-key')==key:
        sent.append(req.post_data_json)
        n=len(sent)
        answer='RESPONSE_'+str(n)
        if '记忆管家' in str(sent[-1]['system']):
            # Test both a legitimate extraction and an attempt to alter a manual entry.
            answer=(f'<update id="{manual_id}">UNWANTED_REWRITE</update><remove id="{manual_id}"/>'
                    '<add>Extracted_Test_Entry</add><profile>Profile_Test_Entry</profile>')
        usage=dict(input_tokens=11,output_tokens=7,cache_read_input_tokens=2,cache_creation_input_tokens=0)
        events=[dict(type='message_start',message=dict(id='local'+str(n),model='deepseek-flash',usage=usage)),dict(type='content_block_start',index=0,content_block=dict(type='text',text='')),dict(type='content_block_delta',index=0,delta=dict(type='text_delta',text=answer)),dict(type='content_block_stop',index=0),dict(type='message_delta',delta=dict(stop_reason='end_turn'),usage=usage),dict(type='message_stop')]
        return route.fulfill(content_type='text/event-stream',headers=cors,body=''.join('event: '+e['type']+'\ndata: '+json.dumps(e)+'\n\n' for e in events))
    blocked.append(req.method)
    route.abort()
def db(name,store):
    return page.evaluate("""async ([n,s])=>await new Promise((ok,bad)=>{const suffix=n===''?'chat':n.slice(1);const service=localStorage.getItem('zhiyu-open-v2:service')||'https://api.deepseek.com';const r=indexedDB.open('zhiyu-open-v2:'+encodeURIComponent(service)+':'+suffix);r.onsuccess=()=>{const d=r.result;const q=d.transaction(s).objectStore(s).getAll();q.onsuccess=()=>{ok(q.result);d.close()};q.onerror=bad};r.onerror=bad})""",[name,store])
def click(label):
    page.get_by_text(label,exact=True).first.click()
def wait_for(predicate):
    deadline=time.monotonic()+6
    while not predicate():
        assert time.monotonic()<deadline, 'timed out waiting for app state'
        page.wait_for_timeout(60)
def change_service(url, cancel=False):
    address=page.get_by_label('API 地址',exact=True)
    address.fill(url)
    click('切换服务')
    if cancel:
        page.keyboard.press('Escape')
        page.get_by_text('确认切换',exact=True).wait_for(state='hidden')
        return
    with page.expect_event('load'):
        click('确认切换')
    wait_for(lambda:page.evaluate("localStorage.getItem('zhiyu-open-v2:service')")==url)
def check():
    global manual_id
    page.goto(site)
    page.get_by_text('数据管理',exact=True).first.wait_for()
    page.wait_for_timeout(250)
    assert not validated and not sent and not blocked and not errors
    assert len(db('-extras','personas'))==3 and not db('-extras','memories') and not db('-extras','usage') and not db('','sessions')
    print('PASS blank profile, 3 stock personas, no requests')
    click('模型与接口')
    address=page.get_by_label('API 地址',exact=True)
    for invalid in ['http://untrusted.invalid','https://user@mock.invalid','https://mock.invalid/?q=x','https://mock.invalid/#test']:
        address.fill(invalid)
        assert address.get_attribute('aria-invalid')=='true'
        assert not page.get_by_text('切换服务',exact=True).count()
    change_service(api,cancel=True)
    assert not page.evaluate("localStorage.getItem('zhiyu-open-v2:service')")
    change_service(api)
    page.get_by_text('数据管理',exact=True).first.wait_for()
    print('PASS rejected unsafe URLs and cancelled endpoint change')
    field=page.locator('input[type=password]')
    field.fill(pending_key)
    field.press('Enter')
    wait_for(lambda:bool(held))
    assert field.get_attribute('readonly') is not None
    page.get_by_role('button',name='关闭',exact=True).last.click()
    field.wait_for(state='hidden')
    held.pop().fulfill(json={'data':[]},headers={'Access-Control-Allow-Origin':site[:-1]})
    page.wait_for_timeout(300)
    assert not db('-secrets','secrets')
    click('设置')
    click('数据管理')
    field.wait_for()
    assert not field.input_value()
    print('PASS closing settings cancels pending key validation')
    field.fill(html_key)
    field.press('Enter')
    page.get_by_text('接口没有返回有效的模型列表',exact=False).first.wait_for()
    assert not db('-secrets','secrets') and not validated
    print('PASS HTML login page rejected despite HTTP success')
    field.fill(failed_key)
    field.press('Enter')
    page.get_by_text('echo [redacted]',exact=False).first.wait_for()
    assert failed_key not in page.locator('body').inner_text() and not db('-secrets','secrets')
    print('PASS unsuccessful key validation redacts reflected credentials')
    field.fill(key)
    field.press('Enter')
    page.get_by_text('已在本机加密保存',exact=False).first.wait_for()
    assert len(validated)==1 and key not in page.evaluate('JSON.stringify(localStorage)') and key not in str(db('-secrets','secrets'))
    print('PASS mock verification, encrypted storage, HTTP rejection')
    click('人格与风格')
    click('新建人设')
    page.get_by_placeholder('如：老朋友风格').fill('测试预设')
    page.get_by_placeholder('该助手为 DeepSeek',exact=False).fill('Synthetic_Persona')
    click('保存')
    page.get_by_text('测试预设',exact=True).first.locator('../..').get_by_text('使用',exact=True).click()
    page.get_by_role('button',name='关闭',exact=True).last.click()
    assert page.locator('meta[name=referrer]').get_attribute('content')=='no-referrer'
    assert page.evaluate('''async () => {
        const img = new Image()
        const result = new Promise(resolve => {
            document.addEventListener('securitypolicyviolation', e => {
                if(e.violatedDirective==='img-src') resolve(true)
            }, {once:true})
            setTimeout(()=>resolve(false),1200)
        })
        img.src='https://remotepicture.invalid/test.png'
        return result
    }''') and not blocked
    print('PASS remote image blocked by browser policy before network')
    click('记忆')
    click('长期画像')
    click('编辑画像')
    assert page.get_by_placeholder('例如：喜欢先看一个简短的例子',exact=False).count()==1
    page.get_by_role('button',name='取消',exact=True).last.click()
    click('记忆条目')
    click('添加')
    page.get_by_placeholder('一句话描述要记住的内容').fill('Synthetic_Memory')
    click('保存')
    page.get_by_text('Synthetic_Memory',exact=True).first.wait_for()
    page.get_by_role('button',name='关闭',exact=True).last.click()
    page.reload()
    page.wait_for_timeout(550)
    assert len(db('-extras','personas'))==4 and len(db('-extras','memories'))==1
    assert page.evaluate("Object.keys(localStorage).some(k=>k.endsWith(':persona-active'))")
    print('PASS persona selection, memory creation and reload')
    def send(text):
        box=page.get_by_placeholder('请输入消息')
        box.fill(text)
        box.press('Enter')
    for i in range(1,4):
        send('TEST_'+str(i))
        page.get_by_text('RESPONSE_'+str(i),exact=True).first.wait_for()
        page.wait_for_timeout(200)
    assert all(w in str(sent[0]['system']) for w in ('Synthetic_Persona','Synthetic_Memory'))
    print('PASS SSE conversation and selected persona and memory in request')
    send('/compact')
    page.get_by_text('以上对话已压缩',exact=False).first.wait_for()
    send('after compression')
    page.get_by_text('RESPONSE_5',exact=True).first.wait_for()
    page.wait_for_timeout(450)
    assert len(sent)==5 and 'RESPONSE_4' in str(sent[-1]['system']) and 'TEST_1' not in str(sent[-1]['messages'])
    print('PASS manual compression and summary reuse')
    rows=db('-extras','usage')
    assert sum(i['requests'] for i in rows)==5 and sum(i['outputTokens'] for i in rows)==35
    click('用量')
    page.get_by_text('用量统计',exact=True).first.wait_for()
    page.get_by_role('button',name='关闭',exact=True).last.click()
    print('PASS usage counts and dialog')
    click('设置')
    click('数据管理')
    with page.expect_download() as dl:click('下载')
    with zipfile.ZipFile(dl.value.path()) as z:
        raw=b''.join(z.read(i) for i in z.namelist())
        assert key.encode() not in raw and api.encode() not in raw and b'Synthetic_Memory' in raw and b'Synthetic_Persona' in raw
    print('PASS backup includes persona and memory, excludes key and address')
    page.get_by_role('button',name='关闭',exact=True).last.click()
    click('记忆')
    click('编辑')
    page.get_by_placeholder('一句话描述要记住的内容').fill('Synthetic_Changed')
    click('保存')
    page.get_by_text('Synthetic_Changed',exact=True).first.wait_for()
    click('删除')
    page.wait_for_timeout(250)
    assert not db('-extras','memories')
    page.get_by_role('button',name='关闭',exact=True).last.click()
    click('设置')
    click('数据管理')
    picker=page.locator('input[accept*=".zip"]')
    def reject_file(raw, reason):
        picker.set_input_files({'name':'invalid.zip','mimeType':'application/zip','buffer':raw})
        page.get_by_text(reason,exact=False).first.wait_for()
        assert not page.get_by_text('确认导入',exact=True).count()
        assert len(db('','sessions'))==1 and len(db('-extras','personas'))==4
        assert not db('-extras','memories')
    reject_file(b'plain text','无法识别该文件')
    print('PASS malformed backup cannot be confirmed, existing data unchanged')
    sample=io.BytesIO()
    with zipfile.ZipFile(sample,'w',zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('manifest.json',b' '*(32*1024*1024+1))
    reject_file(sample.getvalue(),'备份超出安全大小限制')
    print('PASS over-limit JSON rejected before import')
    sample=io.BytesIO()
    with zipfile.ZipFile(dl.value.path()) as src, zipfile.ZipFile(sample,'w') as dst:
        for name in src.namelist():
            content=src.read(name)
            if name=='app_extras.json':
                obj=json.loads(content)
                obj['memories'].append(obj['memories'][0])
                content=json.dumps(obj).encode()
            dst.writestr(name,content)
    reject_file(sample.getvalue(),'备份中的记忆或人设数据已损坏')
    print('PASS duplicate memory identifiers rejected')
    picker.set_input_files({'name':'example.zip','mimeType':'application/zip','buffer':dl.value.path().read_bytes()})
    page.get_by_text('备份包含',exact=False).first.wait_for()
    assert api in page.get_by_role('dialog').last.inner_text()
    click('确认导入')
    page.wait_for_timeout(700)
    assert db('-extras','memories')[0]['content']=='Synthetic_Memory' and len(db('','sessions'))==1
    assert len(db('-extras','personas'))==4
    print('PASS memory edit, delete and restore from exported backup')
    manual_id=db('-extras','memories')[0]['id']
    if page.get_by_text('模型与接口',exact=True).first.is_visible():
        page.get_by_role('button',name='关闭',exact=True).last.click()
    if page.get_by_text('RESPONSE_5',exact=True).count()==0:
        click('新对话')
        page.get_by_text('RESPONSE_5',exact=True).first.wait_for()
    send('/carry')
    wait_for(lambda:len(db('','sessions'))==2)
    carry=next(row for row in db('','sessions') if not row['messages'])
    assert carry['contextSummary']['text']=='RESPONSE_6'
    click('设置')
    click('模型与接口')
    page.get_by_role('button',name='自动整理记忆',exact=True).click()
    page.get_by_role('option',name='已开启（每轮多一次请求）',exact=True).click()
    page.get_by_role('button',name='关闭',exact=True).last.click()
    send('TEST_AUTOMATIC')
    wait_for(lambda:len(sent)>=8 and len(db('-extras','memories'))>=2 and db('-extras','profile'))
    assert 'RESPONSE_6' in str(sent[6]['system']) and 'TEST_AUTOMATIC' in str(sent[7])
    assert {m['content'] for m in db('-extras','memories')}=={'Synthetic_Memory','Extracted_Test_Entry'}
    assert db('-extras','profile')[0]['text']=='Profile_Test_Entry'
    print('PASS carry summary, automatic extraction and manual-memory protection')
    click('设置')
    click('模型与接口')
    change_service('https://second.invalid')
    field.wait_for()
    assert field.input_value()=='' and not blocked and not errors
    assert not db('','sessions') and not db('-extras','memories') and not db('-extras','usage')
    assert not db('-extras','profile') and len(db('-extras','personas'))==3 and not db('-secrets','secrets')
    click('模型与接口')
    assert '已关闭' in page.get_by_role('button',name='自动整理记忆',exact=True).inner_text()
    change_service(api)
    wait_for(lambda:len(db('','sessions'))==2 and len(db('-extras','personas'))==4)
    assert len(db('-extras','memories'))==2 and len(db('-extras','usage'))>0
    assert len(db('-extras','profile'))==1
    print('PASS service isolation and restoration of original local data')
    click('设置')
    click('数据管理')
    other=ctx.new_page()
    other.set_default_timeout(6000)
    other.goto(site)
    other.get_by_text('设置',exact=True).first.click()
    other.get_by_text('数据管理',exact=True).first.click()
    other.get_by_role('button',name='移除本机当前服务的 API Key？').wait_for()
    page.get_by_role('button',name='移除本机当前服务的 API Key？').click()
    page.get_by_role('button',name='删除',exact=True).first.click()
    field.wait_for()
    assert not db('-secrets','secrets')
    print('PASS key removal')
    other.locator('input[type=password]').wait_for()
    assert other.locator('input[type=password]').input_value()==''
    other.close()
    print('PASS removal clears the credential in a second open tab')
    page.add_init_script("""Object.defineProperty(window.crypto, 'subtle', {value: undefined});localStorage.setItem('chat-demo:api-key', 'OLD_TEST_VALUE');localStorage.setItem('chat-demo:api-origin', 'https://old.invalid')""")
    page.reload()
    field.wait_for()
    assert field.input_value()=='' and page.evaluate("localStorage.getItem('chat-demo:api-key')")=='OLD_TEST_VALUE'
    field.fill(key)
    field.press('Enter')
    page.get_by_text('加密存储不可用',exact=False).first.wait_for()
    assert key not in page.evaluate('JSON.stringify(localStorage)') and not db('-secrets','secrets')
    page.reload()
    field.wait_for()
    assert field.input_value()=='' and len(validated)==2 and not errors and not blocked
    print('PASS volatile fallback and isolation from legacy settings')
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_timeout(300)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors and not blocked
    print('PASS narrow viewport (390 x 844)')
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_BIN') or None)
    ctx=browser.new_context(locale='zh-CN',service_workers='block',viewport={'width':1300,'height':850})
    ctx.route('**/*',intercept)
    page=ctx.new_page()
    page.set_default_timeout(6000)
    page.on("pageerror",lambda error:errors.append(type(error).__name__))
    try:
        check()
    except Exception as e:
        import traceback
        print(type(e).__name__, [(f.name, f.lineno) for f in traceback.extract_tb(e.__traceback__) if f.filename == __file__], 'failures',errors,blocked)
        print('Mock request counters',len(sent),len(validated))
        raise SystemExit(1)
    finally:browser.close()
