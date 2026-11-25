"""Upholstered silhouettes, tailored seams, and hanging textiles in local metres."""
import math
from mathutils import Vector


def cloth(w, a, b, h, fabric):
    # Three connected folds: across the seat, over the front lip, and hanging under gravity.
    nx,ny=38,60
    path=[(-.01*b,.55*h),(-.14*b,.57*h),(-.29*b,.56*h),(-.42*b,.55*h),(-.466*b,.51*h),(-.48*b,.39*h),(-.475*b,.24*h),(-.49*b,.13*h)]
    verts=[]; faces=[]
    for j in range(ny+1):
        v=j/ny
        t=v*(len(path)-1); i=min(int(t),len(path)-2); f=t-i
        y,z=[path[i][k]*(1-f)+path[i+1][k]*f for k in (0,1)]
        for k in range(nx+1):
            u=k/nx
            wave=.021*math.sin(u*math.tau*4+.7*math.sin(v*6))+.008*math.cos(u*math.tau*7-v*3)
            x=(-.28+(u-.5)*.25)*a+.025*math.sin(v*5)+.042*v
            verts.append((x,y-wave*v,z+wave*(1-v)+(.016*math.cos(u*12)+.009*math.sin(u*28))*v))
    for j in range(ny):
        for k in range(nx):
            p=j*(nx+1)+k;faces.append((p,p+1,p+nx+2,p+nx+1))
    mesh=w.mesh('Jacquard throw',verts,faces,fabric,(0,0,0),True)
    solid=mesh.modifiers.new('Woven hem','SOLIDIFY');solid.thickness=.003
    for col in (0,nx):
        w.tube('Rolled throw hem',[verts[j*(nx+1)+col] for j in range(ny+1)],.0025,fabric)
    for k in range(1,nx):
        x,y,z=verts[ny*(nx+1)+k]
        w.tube('Knotted fringe',[(x,y,z),(x+.002*math.sin(k),y-.006,z-.016),(x+.005*math.cos(k),y-.006,z-.034)],.0013,fabric)


def curved(w,a,b,h,mat,accent):
    # One bent upholstered back with a rounded cross section and tapered ends.
    verts=[]; faces=[]; rail=[]
    for i in range(81):
        u=i/80; angle=math.pi*(.06+.88*u)
        x=math.cos(angle)*a*.426; y=math.sin(angle)*b*.81-b*.362
        crest=h*(.75+.24*math.sin(angle)**.7)
        radius=max(.12,min(1,min(u,1-u)*18+.12))**.5
        normal=Vector((math.cos(angle)*b*.81,math.sin(angle)*a*.426)).normalized()
        for j in range(40):
            t=math.tau*j/40
            side=math.copysign(abs(math.cos(t))**.66,math.cos(t))*radius
            up=math.copysign(abs(math.sin(t))**.66,math.sin(t))*radius
            verts.append((x+normal.x*side*b*.119,y+normal.y*side*b*.119,crest*.60+up*crest*.40))
        rail.append((x+normal.x*b*.112*radius,y+normal.y*b*.112*radius,crest*.68))
    for i in range(80):
        for j in range(40):
            p=i*40+j; q=i*40+(j+1)%40;faces.append((p,q,q+40,p+40))
    faces.extend([tuple(reversed(range(40))),tuple(range(80*40,81*40))])
    w.mesh('Continuous curved back',verts,faces,mat,(0,0,0),True)
    w.tube('Outer back topstitch',rail,.0033,mat)
    w.profile('Recessed hardwood plinth',(0,-b*.07,0),[(a*.35,.01),(a*.37,h*.12),(a*.34,h*.20)],w.walnut,b/a,.58)
    w.pillow('Sculpted cushion',(0,-b*.09,h*.34),(a*.90,b*.80,h*.48),mat,.63)


def tufted(w,a,b,h,mat,accent,trim):
    # Pull the upholstery into a staggered diamond lattice. The button depressions
    # and diagonal seams are geometry and remain visible in a clay render.
    nx,nz=108,56; cols=max(4,round(a/.29)); rows=3
    verts=[];faces=[]
    def point(u,v):
        p=u*cols+v*rows; q=u*cols-v*rows
        puff=(abs(math.sin(math.pi*p)*math.sin(math.pi*q)))**.45
        return ((u-.5)*a*.90,b*(.27+.115*v)-.082*puff,h*(.48+.49*v)+.012*math.sin(math.pi*u))
    for j in range(nz+1):
        for i in range(nx+1): verts.append(point(i/nx,j/nz))
    for j in range(nz):
        for i in range(nx):
            k=j*(nx+1)+i;faces.append((k,k+1,k+nx+2,k+nx+1))
    w.mesh('Deep buttoned inside back',verts,faces,mat,(0,0,0),True)
    w.pillow('Upholstered outer back',(0,b*.405,h*.72),(a*.94,b*.15,h*.55),mat,.34,False)
    for j in range(1,2*rows):
        v=j/(2*rows)
        for i in range(1,2*cols):
            if (i+j)%2: continue
            x,y,z=point(i/(2*cols),v)
            w.pillow('Covered button',(x,y-.008,z),(.026,.013,.026),mat,.84,False)
    for s in (-1,1):
        x=s*a*.445
        w.pillow('Rolled arm',(x,.008*b,h*.58),(a*.13,b*.95,h*.51),mat,.64,False)
        w.pillow('Arm scroll',(x,-b*.01,h*.76),(a*.15,b*.98,h*.24),mat,.82,False)
        for y in (-b*.36,b*.36):
            w.profile('Turned walnut foot',(x*.88,y,0),[(.036,.003),(.041,.017),(.027,.039),(.048,.068),(.045,h*.145),(.060,h*.18)],w.walnut)
    w.block('Hardwood seat apron',(0,0,h*.235),(a*.88,b*.84,h*.14),w.walnut,.022)
    for i in range(2 if a>1.3 else 1):
        n=2 if a>1.3 else 1
        w.pillow('Tailored seat',(((i+.5)/n-.5)*a*.83,-b*.06,h*.385),(a*.83/n,b*.78,h*.24),mat,.34)
