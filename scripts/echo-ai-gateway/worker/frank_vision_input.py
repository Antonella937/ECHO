"""Bounded multimodal input. No network or file-path media."""
import base64,io,json,re,warnings
MAX_BODY=8_000_000
MAX_TEXT=160_000
MAX_IMAGE=1_500_000
MAX_PIXELS=8_000_000
MAX_IMAGES=4
DATA_URL=re.compile(r'^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$',re.ASCII)
def decode_image(url):
    from PIL import Image,ImageOps
    m=DATA_URL.fullmatch(url)
    if not m:raise ValueError('IMAGE_DATA_URL_REQUIRED')
    try:
        raw=base64.b64decode(m.group(2),validate=True)
        if not 0<len(raw)<=MAX_IMAGE:raise ValueError('INVALID_IMAGE_SIZE')
        with warnings.catch_warnings():
            warnings.simplefilter('error',Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as im:
                if im.format!={'jpeg':'JPEG','png':'PNG','webp':'WEBP'}[m.group(1)] or getattr(im,'n_frames',1)!=1:raise ValueError('INVALID_IMAGE_FORMAT')
                if im.width*im.height>MAX_PIXELS or min(im.size)<16:raise ValueError('INVALID_IMAGE_DIMENSIONS')
                im.load()
                out=ImageOps.exif_transpose(im).convert('RGB')
                out.thumbnail((1024,1024))
                return out
    except Exception as e:raise ValueError('INVALID_IMAGE') from e
def validate_payload(data, *, decode=False):
    if not isinstance(data,dict) or not set(data)<={'model','messages','max_tokens','stream'}:raise ValueError('INVALID_PAYLOAD')
    if data.get('model')!='frank-a10' or data.get('stream',False) is not False:raise ValueError('INVALID_MODEL')
    cap=data.get('max_tokens',512)
    if type(cap) is not int or not 1<=cap<=512:raise ValueError('INVALID_TOKEN_LIMIT')
    if len(json.dumps(data,ensure_ascii=False).encode())>MAX_BODY:raise ValueError('PAYLOAD_LIMIT')
    msgs=data.get('messages')
    if not isinstance(msgs,list) or len(msgs)!=2:raise ValueError('INVALID_MESSAGES')
    for m,role in zip(msgs,('system','user')):
        if not isinstance(m,dict) or set(m)!={'role','content'} or m['role']!=role:raise ValueError('INVALID_MESSAGES')
    system,user=(m['content'] for m in msgs)
    if not isinstance(system,str) or not system.strip():raise ValueError('INVALID_SYSTEM')
    if isinstance(user,str):
        if not user.strip() or len((system+user).encode())>MAX_TEXT:raise ValueError('INVALID_TEXT')
        return msgs,0
    if not isinstance(user,list) or not 2<=len(user)<=12:raise ValueError('INVALID_MULTIMODAL_CONTENT')
    converted=[];images=0;text_bytes=len(system.encode());has_text=False
    for item in user:
        if not isinstance(item,dict):raise ValueError('INVALID_CONTENT_ITEM')
        if set(item)=={'type','text'} and item['type']=='text' and isinstance(item['text'],str):
            has_text=has_text or bool(item['text'].strip());text_bytes+=len(item['text'].encode());converted.append(dict(item))
        elif set(item)=={'type','image_url'} and item['type']=='image_url' and isinstance(item['image_url'],dict) and set(item['image_url'])=={'url'}:
            images+=1
            if images>MAX_IMAGES:raise ValueError('TOO_MANY_IMAGES')
            url=item['image_url']['url']
            if not isinstance(url,str) or len(url)>2*MAX_IMAGE or not DATA_URL.fullmatch(url):raise ValueError('IMAGE_DATA_URL_REQUIRED')
            converted.append({'type':'image','image':decode_image(url)} if decode else item)
        else:raise ValueError('INVALID_CONTENT_ITEM')
    if not images or not has_text or text_bytes>MAX_TEXT:raise ValueError('INVALID_MULTIMODAL_CONTENT')
    return [{'role':'system','content':system},{'role':'user','content':converted}],images
def prepare_inputs(data,tokenizer,processor):
    msgs,count=validate_payload(data,decode=True)
    inputs=(processor if count else tokenizer).apply_chat_template(msgs,tokenize=True,return_dict=True,return_tensors='pt',add_generation_prompt=True,enable_thinking=False)
    if count and ('pixel_values' not in inputs or not inputs['pixel_values'].numel() or 'image_grid_thw' not in inputs or inputs['image_grid_thw'].shape[0]!=count):raise ValueError('MISSING_VISUAL_TENSORS')
    if inputs['input_ids'].shape[1]>8192:raise ValueError('CONTEXT_LIMIT')
    return inputs
