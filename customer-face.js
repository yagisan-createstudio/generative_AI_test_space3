// A curved facial surface driven by expression, gaze and speech signals.
export function createCustomerFace(T, head, atlasURL) {
  const width=320,height=388;
  const canvas=document.createElement("canvas");
  canvas.width=width;
  canvas.height=height;
  const context=canvas.getContext("2d",{willReadFrequently:true});
  const mouthLayer=document.createElement("canvas");
  mouthLayer.width=width;
  mouthLayer.height=height;
  const mouth=mouthLayer.getContext("2d");
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const geometry=new T.BufferGeometry();
  const rings=[
    // Height, half width, forward depth, source photo row.
    [-.144,.033,.082,354],[-.131,.060,.099,338],[-.109,.080,.107,316],
    [-.088,.094,.112,294],[-.066,.103,.113,270],[-.041,.110,.109,243],
    [-.014,.117,.106,215],[.012,.123,.101,187],[.034,.126,.099,163],
    [.059,.126,.097,138],[.086,.127,.090,112],[.110,.125,.082,86],
    [.134,.114,.066,59],[.154,.093,.046,36],[.172,.063,.020,15],
    [.182,.025,.006,3]
  ];
  const columns=29,vertices=[],uv=[],indices=[];
  for(const [y,radius,depth,row] of rings){
    for(let column=0;column<columns;column++){
      const theta=(column/(columns-1)-.5)*Math.PI;
      const x=Math.sin(theta)*radius;
      const cheek=Math.cos(theta);
      const nose=Math.exp(-((x/.026)**2)-(((y+.044)/.036)**2))*.024;
      vertices.push(x,y,depth*Math.pow(cheek,.71)+nose);
      uv.push((160+x*1060)/width,1-row/height);
    }
  }
  for(let row=0;row<rings.length-1;row++){
    for(let column=0;column<columns-1;column++){
      const a=row*columns+column,b=a+1,c=a+columns,d=c+1;
      indices.push(a,b,c,b,d,c);
    }
  }
  geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const surface=new T.Mesh(geometry,new T.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.46}));
  surface.visible=false;
  surface.castShadow=true;
  head.add(surface);

  const atlas=new Image();
  let ready=false,lastPaint=-Infinity;
  atlas.onload=()=>{ready=true;};
  atlas.src=atlasURL;
  const sourceX=[180,902,1634];
  function frame(target,index) {
    target.drawImage(atlas,sourceX[index],0,width,height,0,0,width,height);
  }
  function paint(blink,anger,speech,gaze) {
    context.clearRect(0,0,width,height);
    context.globalAlpha=1;
    frame(context,0);
    context.globalAlpha=anger*.80;
    frame(context,2);
    context.globalAlpha=1;
    if(speech>.02){
      mouth.clearRect(0,0,width,height);
      frame(mouth,1);
      const mask=mouth.createRadialGradient(160,279,8,160,279,70);
      mask.addColorStop(0,"#000");
      mask.addColorStop(.59,"#000c");
      mask.addColorStop(1,"#0000");
      mouth.globalCompositeOperation="destination-in";
      mouth.fillStyle=mask;
      mouth.fillRect(0,0,width,height);
      mouth.globalCompositeOperation="source-over";
      context.globalAlpha=speech;
      context.drawImage(mouthLayer,0,0);
      context.globalAlpha=1;
    }
    if(blink>.035){
      for(const [x,y] of [[114,190],[211,184]]){
        context.save();
        context.translate(x+gaze,y);
        context.globalAlpha=blink;
        const skin=context.createLinearGradient(0,-9,0,8);
        skin.addColorStop(0,"#8e5b42");
        skin.addColorStop(.48,"#bf8862");
        skin.addColorStop(1,"#a97354");
        context.fillStyle=skin;
        context.beginPath();
        context.moveTo(-23,1);
        context.quadraticCurveTo(1,-17,24,-1);
        context.quadraticCurveTo(2,15,-23,1);
        context.fill();
        context.strokeStyle="#613e32";
        context.lineWidth=1.6;
        context.beginPath();
        context.moveTo(-19,2);
        context.quadraticCurveTo(1,7,21,0);
        context.stroke();
        context.restore();
      }
    }
    texture.needsUpdate=true;
  }

  const position=geometry.attributes.position;
  return {
    surface,
    update(time,{anger,speech,blink,gaze}){
      if(!ready)return false;
      if(time-lastPaint>=38){
        lastPaint=time;
        paint(blink,anger,speech,gaze);
      }
      for(let i=0;i<position.count;i++){
        const x=vertices[i*3], y=vertices[i*3+1], z=vertices[i*3+2];
        const center=Math.exp(-((x/.075)**2));
        const jaw=Math.max(0,Math.min(1,(-y-.052)/.09));
        const brow=Math.exp(-(((y-.035)/.026)**2))*center;
        position.setXYZ(i,x+gaze*.00025*brow,y-jaw*speech*.012-brow*anger*.004,z+jaw*speech*.004);
      }
      position.needsUpdate=true;
      surface.visible=true;
      return true;
    }
  };
}
