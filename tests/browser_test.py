"""Browser integration checks. Requires Chromium and requirements-dev.txt."""
import json
from pathlib import Path
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from playwright.sync_api import sync_playwright
from browser_support import ROOT, serve, launch, restrict_network, wait_for_condition

class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = serve()
        cls.origin = cls.server.__enter__()
        cls.pw = sync_playwright().start()
        cls.browser = launch(cls.pw)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.__exit__(None, None, None)

    def setUp(self):
        self.context = self.browser.new_context(viewport={'width': 1440, 'height': 1000})
        restrict_network(self.context, self.origin)
        self.page = self.context.new_page()
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('dialog', lambda dialog: dialog.accept())
        self.page.goto(self.origin + '/AIPaint/')
        wait_for_condition(self.page, '() => !!window.paintAgent && window.paintAgent.getState().revision === 1')

    def tearDown(self):
        self.assertEqual(self.errors, [])
        self.context.close()

    def state(self):
        return self.page.evaluate('paintAgent.getState()')

    def test_01_pages_subpath_and_initial_state(self):
        self.assertEqual(self.page.title(), 'AIPaint — Pixel workspace')
        self.assertEqual(self.state()['width'], 128)
        self.assertFalse(self.state()['githubStored'])
        self.assertEqual(self.page.locator('#status').get_attribute('class'), 'status')

    def test_02_pointer_draw_undo_redo(self):
        box = self.page.locator('#canvas').bounding_box()
        self.page.mouse.move(box['x'] + 40, box['y'] + 40)
        self.page.mouse.down()
        self.page.mouse.move(box['x'] + 80, box['y'] + 80, steps=8)
        self.page.mouse.up()
        self.assertEqual(self.state()['revision'], 2)
        self.assertGreater(self.page.evaluate('paintAgent.composite().data.filter((x,i)=>i%4===3&&x>0).length'), 0)
        self.page.locator('#undo').click()
        self.assertEqual(self.state()['revision'], 3)
        self.assertEqual(self.page.evaluate('paintAgent.composite().data.some(x=>x>0)'), False)
        self.page.locator('#redo').click()
        self.assertEqual(self.state()['revision'], 4)

    def test_03_invalid_batch_is_atomic(self):
        self.page.locator('#commands').fill(json.dumps([{'type':'shape.rect','layerId':'ink','x':0,'y':0,'width':4,'height':4,'fill':'#FF0000FF'},{'type':'runScript'}]))
        self.page.locator('#apply-json').click()
        self.assertEqual(self.state()['revision'], 1)
        self.assertIn('UNKNOWN_COMMAND', self.page.locator('#status').inner_text())

    def test_04_project_roundtrip_preserves_layers(self):
        self.page.locator('#demo').click()
        wait_for_condition(self.page, '() => paintAgent.getState().layers.length === 2')
        before = self.page.evaluate('Array.from(paintAgent.composite().data)')
        project = self.page.evaluate('paintAgent.exportProject({documentId:paintAgent.getState().documentId, revision:paintAgent.getState().revision})')
        old_id = self.state()['documentId']
        self.page.locator('#open-project').set_input_files({'name':'project.paint.json','mimeType':'application/json','buffer':json.dumps(project).encode()})
        wait_for_condition(self.page, '() => paintAgent.getState().revision === 0')
        self.assertNotEqual(self.state()['documentId'], old_id)
        self.assertEqual(before, self.page.evaluate('Array.from(paintAgent.composite().data)'))

    def test_05_png_bytes_dimensions_and_transparency(self):
        self.page.locator('#demo').click()
        wait_for_condition(self.page, '() => paintAgent.getState().layers.length === 2')
        result = self.page.evaluate('''async () => {
          const a=paintAgent,s=a.getState(),im=await a.exportImage({documentId:s.documentId,revision:s.revision});
          const bmp=await createImageBitmap(im.blob),c=document.createElement('canvas'); c.width=bmp.width;c.height=bmp.height;
          const x=c.getContext('2d');x.drawImage(bmp,0,0);const data=x.getImageData(0,0,c.width,c.height).data,expected=a.composite().data;
          return {width:bmp.width,height:bmp.height,bytes:im.byteLength,hash:im.sha256,alpha:data[3],equal:data.every((v,i)=>v===expected[i])};
        }''')
        self.assertEqual((result['width'], result['height'], result['alpha']), (128,128,0))
        self.assertEqual(len(result['hash']),64)
        self.assertTrue(result['equal'])

    def test_06_stale_revision_and_publish_status(self):
        result = self.page.evaluate('''() => {
          const a=paintAgent,s=a.getState();a.applyBatch({documentId:s.documentId,expectedRevision:s.revision,batchId:'test-edit',commands:[{type:'pixel.set',layerId:'ink',x:1,y:1,color:'#FFFFFFFF'}]});
          let conflict,publish;try{a.undo({documentId:s.documentId,expectedRevision:s.revision})}catch(e){conflict=e.code}
          try{a.preparePublish()}catch(e){publish=e.code}return {conflict,publish};
        }''')
        self.assertEqual(result, {'conflict':'REVISION_CONFLICT','publish':'PUBLISH_UNAVAILABLE'})

    def test_07_json_tool_and_layer_controls(self):
        self.page.locator('#apply-json').click()
        self.assertEqual(self.state()['revision'],2)
        self.page.locator('#add-layer').click()
        self.assertEqual(len(self.state()['layers']),2)
        self.page.locator('#layers input[type=checkbox]').first.uncheck()
        self.assertEqual(self.state()['layers'][-1]['visible'],False)

    def test_08_old_autosave_not_overwritten_on_load(self):
        self.page.evaluate("localStorage.setItem('aipaint-project-v0.1', 'sentinel')")
        self.page.reload()
        self.page.wait_for_timeout(650)
        self.assertEqual(self.page.evaluate("localStorage.getItem('aipaint-project-v0.1')"),'sentinel')

    def test_09_job_failure_does_not_replace_active_document(self):
        job = json.loads((ROOT/'examples/slime.json').read_text())
        job['checks']['maxOpaqueColors']=1
        result = self.page.evaluate('''job => {
          const a=paintAgent,s=a.getState(); let code;
          try{a.runJob({job,replace:true,expectedDocumentId:s.documentId,expectedRevision:s.revision})}catch(e){code=e.code}
          return {code,unchanged:a.getState().documentId===s.documentId&&a.getState().revision===s.revision};
        }''', job)
        self.assertEqual(result,{'code':'CHECK_FAILED','unchanged':True})

    def test_10_mobile_and_screenshot(self):
        self.page.locator('#demo').click()
        wait_for_condition(self.page, '() => paintAgent.getState().layers.length === 2')
        folder = ROOT/'outputs'/'test';folder.mkdir(parents=True,exist_ok=True)
        self.page.screenshot(path=str(folder/'desktop.png'),full_page=True)
        self.page.set_viewport_size({'width':390,'height':844})
        self.assertTrue(self.page.locator('#canvas').is_visible())
        self.page.screenshot(path=str(folder/'mobile.png'),full_page=True)

    def test_11_tool_router_handoff_does_not_fall_back_to_pixel(self):
        self.assertEqual(self.page.evaluate("aipaintToolRouter.route().toolId"), 'pixel')
        self.page.locator('#production-purpose').select_option('3d-model')
        route = self.page.evaluate("aipaintToolRouter.route()")
        self.assertEqual(route['toolId'], 'blender-3d')
        self.assertFalse(route['available'])
        self.assertTrue(route['requiresHandoff'])
        self.assertIn('Pixel Coreへ代替しません', self.page.locator('#route-summary').inner_text())

    def test_12_local_blockout_modeler(self):
        self.page.locator('#production-purpose').select_option('3d-blockout')
        route = self.page.evaluate("aipaintToolRouter.route()")
        self.assertEqual(route['toolId'], 'blockout-3d')
        self.assertTrue(route['available'])
        self.assertTrue(self.page.locator('#open-routed-tool').is_visible())
        self.page.goto(self.origin + '/AIPaint/modeler.html')
        wait_for_condition(self.page, '() => !!window.blockoutModeler && blockoutModeler.getState().objects.length === 1')
        result = self.page.evaluate("""() => {
          const sphere=blockoutModeler.addObject('sphere',{name:'Head',position:[0,1.5,0],scale:[.8,.8,.8]});
          blockoutModeler.updateObject(sphere.id,{rotation:[0,30,0]});
          return {count:blockoutModeler.getState().objects.length,obj:blockoutModeler.exportOBJ()};
        }""")
        self.assertEqual(result['count'], 2)
        self.assertIn('o Head', result['obj'])
        self.assertIn('f ', result['obj'])
        self.assertTrue(self.page.locator('#model-canvas').is_visible())

    def test_13_modeler_transform_gizmos(self):
        self.page.goto(self.origin + '/AIPaint/modeler.html')
        wait_for_condition(self.page, '() => !!window.blockoutModeler && blockoutModeler.getState().objects.length === 1')
        self.page.evaluate("blockoutModeler.setCamera({yaw:35,pitch:22,distance:8,target:[0,0,0]})")
        canvas = self.page.locator('#model-canvas')
        box = canvas.bounding_box()

        def drag_axis(mode, axis, pixels):
            self.page.evaluate(f"blockoutModeler.setGizmoMode('{mode}')")
            gizmo = self.page.evaluate("blockoutModeler.getGizmoState()")
            handle = next(h for h in gizmo['handles'] if h['axis'] == axis)
            dx = handle['to']['x'] - handle['from']['x']
            dy = handle['to']['y'] - handle['from']['y']
            length = max((dx * dx + dy * dy) ** .5, 1)
            sx, sy = box['x'] + handle['to']['x'], box['y'] + handle['to']['y']
            self.page.mouse.move(sx, sy)
            self.page.mouse.down()
            self.page.mouse.move(sx + dx / length * pixels, sy + dy / length * pixels, steps=8)
            self.page.mouse.up()

        before_x = self.page.evaluate("blockoutModeler.getState().objects[0].position[0]")
        drag_axis('translate', 'x', 70)
        after_x = self.page.evaluate("blockoutModeler.getState().objects[0].position[0]")
        self.assertGreater(after_x, before_x + .15)

        before_scale = self.page.evaluate("blockoutModeler.getState().objects[0].scale[1]")
        drag_axis('scale', 'y', 55)
        after_scale = self.page.evaluate("blockoutModeler.getState().objects[0].scale[1]")
        self.assertGreater(after_scale, before_scale + .1)

        self.page.evaluate("blockoutModeler.setGizmoMode('rotate')")
        gizmo = self.page.evaluate("blockoutModeler.getGizmoState()")
        ring = next(h for h in gizmo['handles'] if h['axis'] == 'z')
        cx, cy, radius = ring['center']['x'], ring['center']['y'], ring['radius']
        self.page.mouse.move(box['x'] + cx + radius, box['y'] + cy)
        self.page.mouse.down()
        self.page.mouse.move(box['x'] + cx, box['y'] + cy + radius, steps=8)
        self.page.mouse.up()
        rotation_z = self.page.evaluate("blockoutModeler.getState().objects[0].rotation[2]")
        self.assertGreater(abs(rotation_z), 45)
        self.assertIn('Z軸で回転しました', self.page.locator('#status').inner_text())

    def test_14_modeler_object_mode_v02_workflow(self):
        self.page.goto(self.origin + '/AIPaint/modeler.html')
        wait_for_condition(self.page, '() => !!window.blockoutModeler && blockoutModeler.getState().objects.length === 1')
        result = self.page.evaluate("""() => {
          const base=blockoutModeler.getState().objects[0];
          const arm=blockoutModeler.addObject('capsule',{name:'Arm',position:[2,0,0]});
          const hand=blockoutModeler.addObject('wedge',{name:'Hand',position:[3,0,0]});
          blockoutModeler.setParent(hand.id,arm.id);
          const group=blockoutModeler.groupObjects([base.id,arm.id],'Body');
          blockoutModeler.updateObject(group.id,{position:[2,0,0]});
          const moved=blockoutModeler.getState();
          const movedArm=moved.objects.find(o=>o.id===arm.id);
          const movedHand=moved.objects.find(o=>o.id===hand.id);
          const mirrored=blockoutModeler.mirrorSubtree(arm.id,'x');
          blockoutModeler.setCamera({projection:'orthographic',yaw:0,pitch:0,orthoScale:7});
          return {
            types:moved.objects.map(o=>o.type),
            armX:movedArm.position[0],
            handX:movedHand.position[0],
            parent:movedHand.parentId,
            mirrorCount:mirrored.length,
            projection:blockoutModeler.getState().camera.projection,
            obj:blockoutModeler.exportOBJ()
          };
        }""")
        self.assertIn('capsule', result['types'])
        self.assertIn('wedge', result['types'])
        self.assertGreater(result['armX'], 2.5)
        self.assertGreater(result['handX'], 3.5)
        self.assertIsNotNone(result['parent'])
        self.assertGreaterEqual(result['mirrorCount'], 2)
        self.assertEqual(result['projection'], 'orthographic')
        self.assertIn('o Arm', result['obj'])
        self.assertIn('Orthographic', self.page.locator('#projection-label').inner_text())

        count_before = self.page.evaluate("blockoutModeler.getState().objects.length")
        self.page.evaluate("blockoutModeler.undo()")
        count_after_undo = self.page.evaluate("blockoutModeler.getState().objects.length")
        self.assertLess(count_after_undo, count_before)
        self.page.evaluate("blockoutModeler.redo()")
        self.assertEqual(self.page.evaluate("blockoutModeler.getState().objects.length"), count_before)

        self.page.evaluate("""() => {
          const state=blockoutModeler.getState();
          const arm=state.objects.find(o=>o.name==='Arm');
          blockoutModeler.select(arm.id,arm.id);
          blockoutModeler.updateObject(arm.id,{rotation:[0,0,90],position:[0,0,0]});
          blockoutModeler.setAxisSpace('local');
          blockoutModeler.setGizmoMode('translate');
          blockoutModeler.setSnap({enabled:true,translate:.5});
        }""")
        canvas = self.page.locator('#model-canvas')
        box = canvas.bounding_box()
        gizmo = self.page.evaluate("blockoutModeler.getGizmoState()")
        handle = next(h for h in gizmo['handles'] if h['axis'] == 'x')
        dx = handle['to']['x'] - handle['from']['x']
        dy = handle['to']['y'] - handle['from']['y']
        length = max((dx * dx + dy * dy) ** .5, 1)
        sx, sy = box['x'] + handle['to']['x'], box['y'] + handle['to']['y']
        self.page.mouse.move(sx, sy)
        self.page.mouse.down()
        self.page.mouse.move(sx + dx / length * 90, sy + dy / length * 90, steps=8)
        self.page.mouse.up()
        moved = self.page.evaluate("""() => {
          const o=blockoutModeler.getState().objects.find(o=>o.name==='Arm');
          return o.position;
        }""")
        self.assertLess(abs(moved[0]), .2)
        self.assertGreater(abs(moved[1]), .4)
        self.assertAlmostEqual(moved[1] / .5, round(moved[1] / .5), places=6)

    def test_15_touch_layout_and_sample_navigation(self):
        page = self.browser.new_page(viewport={'width':375,'height':755}, has_touch=True, is_mobile=True)
        self.addCleanup(page.context.close)
        restrict_network(page.context, self.origin)
        page.on('pageerror', lambda e: self.errors.append(str(e)))
        page.goto(self.origin + '/AIPaint/?sample=cat')
        page.wait_for_selector('#layers .layer')
        self.assertEqual(page.locator('#layers .layer').count(), 4)
        for width, height in [(375,755), (320,568), (390,844), (780,844), (1024,740)]:
            page.set_viewport_size({'width':width,'height':height})
            wait_for_condition(page, """() => {
              const c = document.querySelector('#canvas').getBoundingClientRect();
              const area = document.querySelector('#area').getBoundingClientRect();
              return c.top >= area.top && c.bottom <= area.bottom && c.bottom <= innerHeight &&
                c.left >= area.left && c.right <= area.right && document.documentElement.scrollWidth <= innerWidth;
            }""")
        page.set_viewport_size({'width':375,'height':755})
        page.tap('#bottle')
        self.assertEqual(page.locator('#layers .layer').count(), 3)
        self.assertLessEqual(page.evaluate('window.scrollY'), 1)
        page.tap('#active-name')
        page.get_by_role('button', name='薬液', exact=True).tap()
        page.tap('#to-canvas')
        page.tap('[data-tool="brush"]')
        page.tap('#canvas', position={'x':5,'y':5})
        self.assertEqual(page.evaluate('paintAgent.getState().revision'), 2)
        page.tap('#undo')
        self.assertEqual(page.evaluate('paintAgent.getState().canRedo'), True)

    def test_16_recolor_one_layer_then_eyedrop_and_restore(self):
        page = self.page
        page.click('#cat')
        def pixels(layer):
            return page.evaluate('id => Array.from(paintAgent.readLayer(id).data)', layer)
        old = pixels('scarf')
        cat = pixels('cat')
        pos = (24 * 40 + 15) * 4
        self.assertEqual(old[pos:pos+4], [240,105,63,255])
        page.click('[data-tool="replace"]')
        page.click('[data-color="#4dbb83"]')
        box = page.locator('#canvas').bounding_box()
        move = dict(x=box['x'] + 15.5*box['width']/40, y=box['y'] + 24.5*box['height']/40)
        page.mouse.click(**move)
        changed = pixels('scarf')
        for n in range(0,len(old),4):
            expected = [77,187,131,255] if old[n:n+4] == [240,105,63,255] else old[n:n+4]
            self.assertEqual(changed[n:n+4],expected)
        self.assertEqual(cat, pixels('cat'))
        page.click('#undo')
        self.assertEqual(pixels('scarf'),old)
        page.click('#redo')
        page.click('[data-color="#ffffff"]')
        page.click('[data-tool="pick"]')
        page.mouse.click(**move)
        self.assertEqual(page.input_value('#color'), '#4dbb83')
        self.assertEqual(page.locator('[data-tool="replace"]').get_attribute('aria-pressed'),'true')
        wait_for_condition(page, "() => localStorage.getItem('aipaint-project-v0.1') !== null")
        saved = page.evaluate("localStorage.getItem('aipaint-project-v0.1')")
        page.goto(self.origin + '/AIPaint/?sample=bottle')
        page.wait_for_selector('#resume')
        page.wait_for_timeout(450)
        self.assertEqual(page.evaluate("localStorage.getItem('aipaint-project-v0.1')"),saved)
        page.click('#resume')
        self.assertEqual(pixels('scarf'),changed)

    def test_17_png_roundtrip_scale_and_rejected_import(self):
        page = self.page
        page.click('#files')
        page.click('[data-side="16"]')
        page.fill('#height','8')
        page.click('#new-document')
        self.assertEqual((self.state()['width'], self.state()['height']), (16,8))
        page.click('#grid')
        page.click('#canvas',position={'x':1,'y':1})
        page.select_option('#scale','4')
        with page.expect_download() as info:
            page.click('#save-png')
        png = info.value.path().read_bytes()
        self.assertEqual(int.from_bytes(png[16:20],'big'),64)
        self.assertEqual(int.from_bytes(png[20:24],'big'),32)
        page.click('#files')
        before = self.state()
        def load(data):
            page.set_input_files('#open-project', {'name':'test.png','mimeType':'image/png','buffer':data})
        load(png[:16]+(1025).to_bytes(4,'big')+png[20:])
        page.wait_for_selector('#file-error:not(:empty)')
        self.assertEqual(self.state(),before)
        load(png)
        page.wait_for_selector('#file-panel',state='hidden')
        self.assertEqual(self.state()['width'],64)
        self.assertEqual(self.state()['height'],32)
        self.assertEqual(page.evaluate("""() => {
          const d = paintAgent.composite().data;
          return Array.from(d).filter((v,i) => i%4 === 3 && v).length;
        }"""),16)
        self.assertEqual(page.evaluate('Array.from(paintAgent.composite().data.slice(0,4))'), [36,87,73,255])
        self.assertEqual(page.evaluate('paintAgent.composite().data[4*4+3]'),0)

    def test_18_pan_and_hidden_layer_do_not_draw(self):
        page = self.page
        page.select_option('#zoom','16')
        page.click('#pan')
        before = page.eval_on_selector('#area','el => el.scrollLeft')
        r = page.locator('#area').bounding_box()
        x,y = r['x']+170, r['y']+150
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x-100,y-50,steps=4)
        page.mouse.up()
        self.assertGreater(page.eval_on_selector('#area','el => el.scrollLeft'),before)
        self.assertEqual(self.state()['revision'],1)
        page.select_option('#zoom','fit')
        self.assertTrue(page.is_disabled('#pan'))
        page.locator('#layers input').first.uncheck()
        page.click('#canvas')
        self.assertEqual(self.state()['revision'],2)
        self.assertIn('HIDDEN_LAYER',page.inner_text('#status'))
        self.assertFalse(page.evaluate("paintAgent.readLayer('ink').data.some(Boolean)"))

    def test_19_copy_one_stroke_to_json_without_redrawing(self):
        page = self.page
        page.click('#canvas')
        current = self.state()
        page.click('#last-command')
        commands = json.loads(page.input_value('#commands'))
        self.assertEqual(self.state(),current)
        self.assertEqual(commands[0]['type'],'brush.stroke')
        commands[0]['points'] = [{'x':0,'y':0}]
        commands[0]['color'] = '#D42665FF'
        page.fill('#commands', json.dumps(commands))
        page.click('#apply-json')
        self.assertEqual(page.evaluate('Array.from(paintAgent.composite().data.slice(0,4))'),[212,38,101,255])
        page.click('#undo')
        self.assertEqual(page.evaluate('paintAgent.composite().data[3]'),0)
        page.click('#cat')
        self.assertTrue(page.is_disabled('#last-command'))

if __name__ == '__main__':
    unittest.main(verbosity=2)
