import base64,io,unittest
from PIL import Image
from frank_vision_input import validate_payload,prepare_inputs
import frank_serverless as worker
def url():
    b=io.BytesIO();Image.new('RGB',(64,64),'red').save(b,'PNG')
    return 'data:image/png;base64,'+base64.b64encode(b.getvalue()).decode()
def payload(content):
    return {'model':'frank-a10','messages':[{'role':'system','content':'Describe observable details.'},{'role':'user','content':content}]}
def photo(u=None):return {'type':'image_url','image_url':{'url':u or url()}}
def text():return {'type':'text','text':'Describe this.'}
class Tensor:
    def __init__(self,shape):self.shape=shape
    def numel(self):return 10
class T(unittest.TestCase):
    def test_text(self):self.assertEqual(validate_payload(payload('hello'))[1],0)
    def test_image(self):
        m,n=validate_payload(payload([text(),photo()]),decode=True);self.assertEqual(n,1);self.assertEqual(m[1]['content'][1]['image'].getpixel((0,0)),(255,0,0))
    def test_four(self):self.assertEqual(validate_payload(payload([text()]+[photo() for _ in range(4)]),decode=True)[1],4)
    def test_five(self):
        with self.assertRaises(ValueError):validate_payload(payload([text()]+[photo() for _ in range(5)]))
    def test_remote(self):
        for u in ['https://example.org/a.png','file:///etc/passwd','/tmp/photo.png']:
            with self.assertRaises(ValueError):validate_payload(payload([text(),photo(u)]))
    def test_invalid(self):
        with self.assertRaises(ValueError):validate_payload(payload([text(),photo('data:image/png;base64,YQ==')]),decode=True)
    def test_mime(self):
        with self.assertRaises(ValueError):validate_payload(payload([text(),photo(url().replace('image/png','image/jpeg'))]),decode=True)
    def test_requires_text(self):
        with self.assertRaises(ValueError):validate_payload(payload([photo(),photo()]))
    def test_missing_tensors(self):
        class Mock:
            def apply_chat_template(self,*a,**k):return {}
        with self.assertRaisesRegex(ValueError,'MISSING_VISUAL_TENSORS'):prepare_inputs(payload([text(),photo()]),Mock(),Mock())
    def test_cap(self):
        p=payload('hello');p['max_tokens']=513
        with self.assertRaises(ValueError):validate_payload(p)
    def test_injection(self):
        p=payload('hello');p['adapter']='/tmp/model'
        with self.assertRaises(ValueError):validate_payload(p)
    def test_serverless(self):
        p=payload([text(),photo()]);self.assertEqual(worker.validate({'input':{'engine':'frank','version':worker.VERSION,'request_id':'a'*32,'payload':p}}),p)
    def test_separate_paths(self):
        class Mock:
            def __init__(self,vision):self.vision=vision;self.called=0
            def apply_chat_template(self,messages,**kwargs):
                self.called+=1
                if self.vision:
                    assert messages[1]['content'][1]['type']=='image'
                    return {'input_ids':Tensor((1,100)),'pixel_values':Tensor((4,4)),'image_grid_thw':Tensor((1,3))}
                return {'input_ids':Tensor((1,10))}
        tok,proc=Mock(False),Mock(True)
        prepare_inputs(payload('hello'),tok,proc);prepare_inputs(payload([text(),photo()]),tok,proc)
        self.assertEqual((tok.called,proc.called),(1,1))
    def test_context_limit(self):
        class Mock:
            def apply_chat_template(self,*a,**k):return {'input_ids':Tensor((1,8193))}
        with self.assertRaisesRegex(ValueError,'CONTEXT_LIMIT'):prepare_inputs(payload('hello'),Mock(),Mock())
if __name__=='__main__':unittest.main()
