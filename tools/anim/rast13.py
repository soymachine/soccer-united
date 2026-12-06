"""quick 13-px rig rasterizer (point-splat supersampling) for motion-critic comparisons."""
import json,sys,os
import numpy as np
sys.path.insert(0,'/home/user/soccer-united/tools/anim'); import rig
from PIL import Image
J=rig.J
PAL={'.':(112,144,0),'#':(0,0,0),'W':(240,240,240),'s':(240,112,16),'h':(160,64,0),'k':(112,32,16),'g':(144,144,144),'R':(240,0,0),'d':(0,48,0),' ':(112,144,0)}
SXr=481/68*0.14; SYr=554/105*0.14; SZr=7.2*0.14
REST_TUN,_=rig.load_rest()   # data/anim/_rig.json (D-CD3) when present
_ov=os.path.join(rig.ROOT,'data','anim','_rig.json'); DK=json.load(open(_ov)).get('figureDepthScale',1.0) if os.path.exists(_ov) else 1.0
if os.environ.get('DK'): DK=float(os.environ['DK'])   # DK=1 reproduces the full §4.5 shear
PROP={'pelvis':(0,5.0),'spine':(0,7.2),'neck':(0,8.2),'head':(0,10.4),'shL':(-3,7.9),'elL':(-3.3,6.4),'haL':(-3.4,5.2),'shR':(3,7.9),'elR':(3.3,6.4),'haR':(3.4,5.2),'hipL':(-1,4.4),'knL':(-1,2.4),'anL':(-1,0.9),'hipR':(1,4.4),'knR':(1,2.4),'anR':(1,0.9)}
REST_PROP=np.array([[PROP[n][0],0,PROP[n][1]] for n in rig.JOINTS],float)
def capsule_pts(a,b,r,step=0.12):
  L=np.linalg.norm(b-a); n=max(2,int(L/step)+1)
  g=np.arange(-r,r+1e-6,step); off=np.array([[x,y,z] for x in g for y in g for z in g if x*x+y*y+z*z<=r*r])
  t=np.linspace(0,1,n)[:,None]; c=a+(b-a)*t
  return (c[:,None,:]+off[None]).reshape(-1,3)
def box_pts(c,R,w,h,d,step=0.15):
  xs=np.arange(-w/2,w/2+1e-6,step); ys=np.arange(-d/2,d/2+1e-6,step); zs=np.arange(-h/2,h/2+1e-6,step)
  p=np.array(np.meshgrid(xs,ys,zs)).reshape(3,-1).T
  return c+p@R.T
def render(fr,rest,facing='S',kit=('W','#','W'),hair='#',ss=6,face=True):
  rot=np.array(fr['rot']); P,toes,G=rig.fk(rot,fr['root'],rest)
  prims=[]  # (points, colorfn)
  shirt,shorts,socks=kit
  # torso: box centered between pelvis-top and spine; use spine G
  sp=P[J['spine']]; prims.append((box_pts(sp+G[J['spine']]@np.array([0,0,-0.1]),G[J['spine']],6,2.8,3.2),shirt))
  prims.append((box_pts(P[0],G[0],5,2,3),shorts))
  for s in 'LR':
    prims.append((capsule_pts(P[J['sh'+s]],P[J['el'+s]],0.5),shirt))
    prims.append((capsule_pts(P[J['el'+s]],P[J['ha'+s]],0.5),'s'))
    prims.append((capsule_pts(P[J['hip'+s]],P[J['kn'+s]],0.95),'s'))
    kn,an=P[J['kn'+s]],P[J['an'+s]]
    mid=kn+(an-kn)*0.35
    prims.append((capsule_pts(kn,mid,0.9),'s')); prims.append((capsule_pts(mid,an,0.9),socks))
    prims.append((capsule_pts(an,toes[s],0.6),'#'))
  # thighs under shorts: shorts drawn later wins by priority? use priority order
  hc=P[J['head']]; hp=capsule_pts(hc,hc+1e-3,2.4,0.15)
  Gh=G[J['head']]; fwd=Gh@np.array([0,1,0]); up=Gh@np.array([0,0,1])
  n=(hp-hc)/2.4
  hcol=np.where((n@up>0.35)|(n@fwd<-0.2),hair,'s')
  prims.append((hp,hcol))
  # priority: head>hands>arms>torso>shorts>legs  -> we use depth then priority
  prio={'head':5}
  # projection
  def proj(p):
    p=p.copy(); p[:,0 if facing in ('E','W') else 1]*=DK   # figureDepthScale on the screen-depth axis only (D-DF3)
    if facing=='S': wx,wy=-p[:,0],p[:,1]
    elif facing=='N': wx,wy=p[:,0],-p[:,1]
    elif facing=='E': wx,wy=p[:,1],p[:,0]   # facing screen-right
    elif facing=='W': wx,wy=-p[:,1],-p[:,0]
    return wx*SXr, wy*SYr-p[:,2]*SZr, (wy*SYr*0+wy)*7.2+p[:,2]*5.276*0.0+wy  # depth ~ wy (near = larger)
  W,H=24,24; buf=np.full((H*ss,W*ss),-1e9); col=np.full((H*ss,W*ss),' ',dtype='<U1')
  order=[]
  for i,(pts,c) in enumerate(prims):
    x,y,dep=proj(pts)
    pr = 3 if i==len(prims)-1 else (1 if (isinstance(c,str) and c==shirt and i<1) else 0)
    dep=dep+ (100 if i==len(prims)-1 else 0)  # head on top (priority rule)
    xi=np.floor((x+W/2)*ss).astype(int); yi=np.floor((y+H-2)*ss).astype(int)
    cc=np.broadcast_to(np.asarray(c),xi.shape)
    ok=(xi>=0)&(xi<W*ss)&(yi>=0)&(yi<H*ss)
    for a,b,d,q in zip(xi[ok],yi[ok],dep[ok],cc[ok]):
      if d>buf[b,a]: buf[b,a]=d; col[b,a]=q
  out=np.full((H,W),' ',dtype='<U1')
  for r in range(H):
    for c in range(W):
      blk=col[r*ss:(r+1)*ss,c*ss:(c+1)*ss].ravel(); cov=blk[blk!=' ']
      if len(cov)>=0.5*ss*ss:
        v,cn=np.unique(cov,return_counts=True); out[r,c]=v[cn.argmax()]
  return out
def trim(g):
  m=g!=' '; rr=np.where(m.any(1))[0]; cc=np.where(m.any(0))[0]
  return g[rr[0]:rr[-1]+1, cc[0]:cc[-1]+1] if len(rr) else g
def toimg(g,scale=8):
  a=np.array([[PAL[c] for c in row] for row in g],np.uint8)
  return Image.fromarray(a).resize((g.shape[1]*scale,g.shape[0]*scale),Image.NEAREST)
def ref_obj(i):
  t=open('/home/user/soccer-united/docs/research/ref-crops/sprites.txt').read().split('# object ')
  for b in t[1:]:
    if b.startswith('%d '%i):
      lines=b.split('\n')[1:]; lines=[l for l in lines if l and not l.startswith('#')]
      w=max(len(l) for l in lines); g=np.array([list(l.ljust(w)) for l in lines])
      g[g=='d']=' '; return trim(g)

# ---- CLI (D/motion-critic): python3 tools/anim/rast13.py <clip,clip> <out.png> [rest=prop|tun]
#  renders every key of each clip in facings S/N/E at the 13-px scale next to ref sprites obj 3/9 (S), 0 (N), 4 (E)
#  and prints rows/width and bottom-aligned silhouette IoU vs the ref. Crude point-splat SDF stand-in, NOT the renderer.
def bottom_iou(a,b):
  A=a!=' ';B=b!=' ';H=max(A.shape[0],B.shape[0]);W=max(A.shape[1],B.shape[1])+4;best=0
  for dx in range(-3,4):
    ca=np.zeros((H,W+8),bool);cb=ca.copy()
    ca[H-A.shape[0]:,4:4+A.shape[1]]=A; cb[H-B.shape[0]:,4+dx:4+dx+B.shape[1]]=B
    best=max(best,(ca&cb).sum()/(ca|cb).sum())
  return best
if __name__=='__main__':
  from PIL import ImageDraw
  clips=sys.argv[1].split(','); out=sys.argv[2]; rest=REST_TUN if (len(sys.argv)>3 and sys.argv[3]=='tun') else REST_PROP
  refs={i:ref_obj(i) for i in (0,3,9,4)}; rows=[]; sc=6
  for cn in clips:
    c=json.load(open(os.path.join(rig.ROOT,'data','anim',cn+'.json')))
    for facing,rid in (('S',[3,9]),('N',[0]),('E',[4])):
      gs=[trim(render(f,rest,facing)) for f in c['frames']]
      print(cn,facing,'rows',[g.shape[0] for g in gs],'IoU',[round(max(bottom_iou(g,refs[r]) for r in rid),2) for g in gs])
      rows.append(('%s %s'%(cn,facing),gs,[refs[r] for r in rid]))
  maxk=max(len(r[1]) for r in rows)
  img=Image.new('RGB',(160+(maxk+3)*11*sc,len(rows)*20*sc),(40,40,40)); d=ImageDraw.Draw(img)
  for i,(lab,gs,rf) in enumerate(rows):
    y=i*20*sc; d.text((4,y+4),lab+'  (ref | keys)',fill=(255,255,255)); x=160
    for g in rf+[None]+gs:
      if g is None: x+=4*sc; continue
      im=toimg(g,sc); img.paste(im,(x,y+19*sc-im.size[1])); x+=im.size[0]+2*sc
  img.save(out); print('wrote',out)
