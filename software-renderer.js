// Perspective canvas renderer for browsers that cannot create a WebGL context.
export class SoftwareRenderer {
  constructor(T) {
    this.T=T;
    this.domElement=document.createElement("canvas");
    this.context=this.domElement.getContext("2d",{alpha:false});
    this.capabilities={getMaxAnisotropy:()=>1};
    this.shadowMap={enabled:false};
    this.textureCache=new WeakMap();
    this.clear=[217,203,185];
    this.isSoftwareRenderer=true;
    this.lastFrame=-Infinity;
  }

  setPixelRatio() {}

  setClearColor(color) {
    this.clear=[color>>16&255,color>>8&255,color&255];
  }

  setSize(width,height) {
    const scale=Math.min(1,610/Math.max(width,height));
    this.width=this.domElement.width=Math.max(1,Math.round(width*scale));
    this.height=this.domElement.height=Math.max(1,Math.round(height*scale));
    this.frame=this.context.createImageData(this.width,this.height);
    this.depth=new Float32Array(this.width*this.height);
    this.roomColor=null;
  }

  render(scene,camera,time) {
    if(!this.frame || time-this.lastFrame<33)return;
    this.lastFrame=time;
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    this.near=camera.near+1e-5;
    this.cameraMatrix=new this.T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(!this.roomColor){
      this.depth.fill(0);
      for(let i=0;i<this.frame.data.length;i+=4){
        this.frame.data[i]=this.clear[0];
        this.frame.data[i+1]=this.clear[1];
        this.frame.data[i+2]=this.clear[2];
        this.frame.data[i+3]=255;
      }
      this.drawObjects(scene,camera,false);
      this.roomColor=this.frame.data.slice();
      this.roomDepth=this.depth.slice();
    }else{
      this.frame.data.set(this.roomColor);
      this.depth.set(this.roomDepth);
    }
    this.drawObjects(scene,camera,true);
    this.context.putImageData(this.frame,0,0);
  }

  drawObjects(scene,camera,drawDynamic) {
    const {Matrix4,Frustum,Sphere}=this.T;
    const frustum=new Frustum().setFromProjectionMatrix(this.cameraMatrix);
    const model=new Matrix4(),instance=new Matrix4();
    const bounds=new Sphere();
    const visit=(node,dynamic)=>{
      if(!node.visible)return;
      const moving=dynamic||node.userData.dynamic;
      if(Boolean(moving)===drawDynamic&&node.isMesh&&node.material.visible!==false){
        const geometry=node.geometry;
        if(!geometry.boundingSphere)geometry.computeBoundingSphere();
        const draw=matrix=>{
          bounds.copy(geometry.boundingSphere).applyMatrix4(matrix);
          if(frustum.intersectsSphere(bounds))this.drawMesh(geometry,node.material,matrix,camera);
        };
        if(node.isInstancedMesh){
          for(let i=0;i<node.count;i++){
            node.getMatrixAt(i,instance);
            draw(model.multiplyMatrices(node.matrixWorld,instance));
          }
        }else{
          draw(node.matrixWorld);
        }
      }
      for(const child of node.children)visit(child,moving);
    };
    visit(scene,false);
  }

  texturePixels(texture) {
    if(!texture?.image)return null;
    const current=this.textureCache.get(texture);
    if(current?.version===texture.version)return current;
    const image=texture.image;
    const width=image.naturalWidth||image.width, height=image.naturalHeight||image.height;
    if(!width||!height)return null;
    const canvas=image.getContext?image:document.createElement("canvas");
    if(canvas!==image){canvas.width=width;canvas.height=height;}
    const context=canvas.getContext("2d",{willReadFrequently:true});
    if(canvas!==image)context.drawImage(image,0,0);
    const pixels={version:texture.version,width,height,data:context.getImageData(0,0,width,height).data};
    this.textureCache.set(texture,pixels);
    return pixels;
  }

  drawMesh(geometry,material,world,camera) {
    const transform=new this.T.Matrix4().multiplyMatrices(this.cameraMatrix,world).elements;
    const normalMatrix=new this.T.Matrix3().getNormalMatrix(world).elements;
    const position=geometry.attributes.position, uv=geometry.attributes.uv;
    const normal=geometry.attributes.normal, index=geometry.index;
    const vertices=new Array(position.count);
    const hex=material.color?.getHex()??0xffffff;
    const rgb=[hex>>16&255,hex>>8&255,hex&255];
    const texture=this.texturePixels(material.map);
    const unlit=material.isMeshBasicMaterial||material.emissiveIntensity>0&&material.emissive?.getHex()!==0;
    for(let i=0;i<position.count;i++){
      const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
      const lighting=normal&&!unlit?Math.max(0,
        normal.getX(i)*(normalMatrix[0]*.31+normalMatrix[1]*.72+normalMatrix[2]*.61)+
        normal.getY(i)*(normalMatrix[3]*.31+normalMatrix[4]*.72+normalMatrix[5]*.61)+
        normal.getZ(i)*(normalMatrix[6]*.31+normalMatrix[7]*.72+normalMatrix[8]*.61)
      ):0;
      vertices[i]=[
        transform[0]*x+transform[4]*y+transform[8]*z+transform[12],
        transform[1]*x+transform[5]*y+transform[9]*z+transform[13],
        transform[3]*x+transform[7]*y+transform[11]*z+transform[15],
        uv?uv.getX(i):0,uv?uv.getY(i):0,
        unlit?1:.70+Math.min(1,lighting)*.30
      ];
    }
    const count=index?index.count:position.count;
    for(let i=0;i<count;i+=3){
      const a=vertices[index?index.getX(i):i];
      const b=vertices[index?index.getX(i+1):i+1];
      const c=vertices[index?index.getX(i+2):i+2];
      if(a[2]>=this.near&&b[2]>=this.near&&c[2]>=this.near){
        this.triangle(a,b,c,rgb,texture,material.side===this.T.DoubleSide);
      }else if(a[2]>=this.near||b[2]>=this.near||c[2]>=this.near){
        const clipped=[];
        for(const [from,to] of [[c,a],[a,b],[b,c]]){
          const fromInside=from[2]>=this.near,toInside=to[2]>=this.near;
          if(fromInside!==toInside){
            const t=(this.near-from[2])/(to[2]-from[2]);
            clipped.push(from.map((n,j)=>n+(to[j]-n)*t));
          }
          if(toInside)clipped.push(to);
        }
        for(let j=1;j+1<clipped.length;j++){
          this.triangle(clipped[0],clipped[j],clipped[j+1],rgb,texture,material.side===this.T.DoubleSide);
        }
      }
    }
  }

  triangle(a,b,c,rgb,texture,doubleSided) {
    const {width,height,depth}=this;
    const q0=1/a[2],q1=1/b[2],q2=1/c[2];
    const x0=(1+a[0]*q0)*width*.5,y0=(1-a[1]*q0)*height*.5;
    const x1=(1+b[0]*q1)*width*.5,y1=(1-b[1]*q1)*height*.5;
    const x2=(1+c[0]*q2)*width*.5,y2=(1-c[1]*q2)*height*.5;
    const area=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2);
    if(Math.abs(area)<.05||(!doubleSided&&area>0))return;
    const left=Math.max(0,Math.ceil(Math.min(x0,x1,x2)-.5));
    const right=Math.min(width-1,Math.floor(Math.max(x0,x1,x2)-.5));
    const top=Math.max(0,Math.ceil(Math.min(y0,y1,y2)-.5));
    const bottom=Math.min(height-1,Math.floor(Math.max(y0,y1,y2)-.5));
    if(left>right||top>bottom)return;
    const data=this.frame.data,invArea=1/area;
    const ds=(y1-y2)*invArea,dt=(y2-y0)*invArea;
    const u0=a[3]*q0,u1=b[3]*q1,u2=c[3]*q2;
    const v0=a[4]*q0,v1=b[4]*q1,v2=c[4]*q2;
    for(let y=top;y<=bottom;y++){
      let s=ds*(left+.5-x2)+(x2-x1)*(y+.5-y2)*invArea;
      let t=dt*(left+.5-x2)+(x0-x2)*(y+.5-y2)*invArea;
      for(let x=left;x<=right;x++,s+=ds,t+=dt){
        const r=1-s-t;
        if(s<0||t<0||r<0)continue;
        const q=s*q0+t*q1+r*q2,pixel=y*width+x;
        if(q<=depth[pixel])continue;
        let red=rgb[0],green=rgb[1],blue=rgb[2];
        if(texture){
          const u=(s*u0+t*u1+r*u2)/q,v=(s*v0+t*v1+r*v2)/q;
          const tx=Math.max(0,Math.min(texture.width-1,Math.floor(u*texture.width)));
          const ty=Math.max(0,Math.min(texture.height-1,Math.floor((1-v)*texture.height)));
          const offset=(ty*texture.width+tx)*4;
          if(texture.data[offset+3]<102)continue;
          red*=texture.data[offset]/255;
          green*=texture.data[offset+1]/255;
          blue*=texture.data[offset+2]/255;
        }
        const shade=s*a[5]+t*b[5]+r*c[5],out=pixel*4;
        data[out]=red*shade;
        data[out+1]=green*shade;
        data[out+2]=blue*shade;
        depth[pixel]=q;
      }
    }
  }
}
