import { useEffect, useRef } from 'react'

// Ilustrasi vektor digambar pada resolusi layar agar tetap tajam pada perangkat seluler.
export function Artwork({ kind, label }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const paint = () => {
      const campus = kind === 'kampus'
      const w = campus ? 580 : 300, h = campus ? 265 : 150
      const ratio = Math.max(2, window.devicePixelRatio || 1)
      canvas.width = w * ratio
      canvas.height = h * ratio
      const c = canvas.getContext('2d')
      if (!c) return
      c.scale(ratio, ratio)
      c.lineJoin = 'round'
      c.lineCap = 'round'
      const poly = (pts, fill, stroke, line = 1.4) => {
        c.beginPath()
        pts.forEach(([x,y],i) => i ? c.lineTo(x,y) : c.moveTo(x,y))
        if (fill) { c.closePath(); c.fillStyle=fill; c.fill() }
        if (stroke) { c.strokeStyle=stroke; c.lineWidth=line; c.stroke() }
      }
      const rect = (x,y,a,b,r,fill) => {
        c.beginPath(); c.roundRect(x,y,a,b,r); c.fillStyle=fill; c.fill()
      }
      const oval = (x,y,a,b,fill) => {
        c.beginPath(); c.ellipse(x,y,a,b,0,0,Math.PI*2); c.fillStyle=fill; c.fill()
      }
      if (campus) {
        const line='#a4bca0', dark='#204f3e', wall='#37654e', roof='#55775b'
        const wing=(x,y,n) => {
          const width=n*19
          poly([[x,y],[x+width,y],[x+width,y+65],[x,y+65]],wall,line)
          poly([[x-10,y],[x+14,y-28],[x+width-12,y-28],[x+width+9,y]],roof,line)
          for(let i=0;i<n;i++){
            const a=x+i*19+4
            for(let j=0;j<2;j++) { rect(a,y+6+j*27,10,18,1,dark); poly([[a+5,y+7+j*27],[a+5,y+23+j*27]],null,line,.7) }
          }
          poly([[x,y+31],[x+width,y+31]],null,line)
        }
        const tree=(x,y,s) => {
          c.save(); c.translate(x,y); c.scale(s,s)
          poly([[0,0],[0,-42]],null,line,2)
          for(const [dx,dy,k] of [[-9,-34,11],[8,-38,12],[0,-47,13]]) oval(dx,dy,k,k*1.15,'#557b5e')
          poly([[-10,-42],[0,-31],[8,-45]],null,line,.8); c.restore()
        }
        c.strokeStyle='#7f9d79'; c.lineWidth=.7
        for (const r of [61,75,90]) { c.beginPath(); c.arc(391,92,r,0,Math.PI*2); c.stroke() }
        oval(391,92,49,49,'#dcc578')
        for(let i=0;i<16;i++) tree(35+i*33,220,.65+(i%3)*.15)
        wing(52,162,9); wing(353,162,9)
        poly([[214,221],[214,129],[288,86],[363,129],[363,221]],wall,line)
        poly([[199,137],[218,112],[288,59],[360,112],[377,137],[289,89]],roof,line,2)
        poly([[216,126],[288,73],[361,126]],null,line)
        poly([[242,141],[289,109],[335,141]],null,line)
        rect(237,148,105,64,1,dark)
        for(let i=0;i<6;i++){rect(238+i*19,147,6,65,0,'#afba96');rect(235+i*19,145,12,4,0,'#d2d1a6')}
        for(let i=0;i<4;i++)rect(226-i*4,214+i*4,126+i*8,2,0,line)
        poly([[288,61],[288,29]],null,line,2)
        poly([[289,30],[311,33],[308,39],[289,37]],'#daae67')
        poly([[289,37],[308,39],[310,45],[289,43]],'#ece9ce')
        ;[27,65,501,543].forEach((x,i)=>tree(x,229+(i%2)*3,1.1+i*.08))
        for(let i=0;i<3;i++)poly([[8+i*15,234+i*5],[563-i*22,234+i*5]],null,line,.9)
        return
      }
      const k=kind, brown=k==='Dompet cokelat'
      oval(150,119,65,6,'#263e3015')
      c.translate(150,77); c.rotate(-.13)
      if(k.startsWith('Dompet')){
        rect(-57,-35,110,70,9,brown?'#563726':'#293934')
        rect(-54,-36,103,13,5,brown?'#986e4b':'#52605a')
        rect(-48,-33,89,5,2,'#d5c3a0')
        rect(-58,-27,114,67,9,brown?'#986344':'#3a4742')
        c.setLineDash([3,3]);c.strokeStyle=brown?'#dbac80':'#a5aaa0';c.lineWidth=1;c.beginPath();c.roundRect(-52,-21,102,55,6);c.stroke();c.setLineDash([])
        rect(24,-6,34,20,5,brown?'#75472e':'#283630');oval(34,4,3,3,'#cfb884')
      } else if(k==='Kunci'){
        c.rotate(.64)
        rect(-42,-22,35,19,6,'#556d7a');rect(-35,-14,21,42,7,'#82979d')
        poly([[-1,0],[12,0],[12,40],[7,46],[2,42],[2,35],[-2,31],[2,27],[-1,22]],'#bdab79','#786e52')
        rect(-12,-34,36,36,9,'#36443d');rect(-7,-29,26,22,5,'#546159')
        c.beginPath();c.ellipse(-11,-31,19,13,-.6,0,Math.PI*2);c.strokeStyle='#93998d';c.lineWidth=4;c.stroke()
      } else if(k==='Payung'){
        poly([[-62,0],[-49,-22],[-22,-38],[0,-41],[29,-36],[50,-21],[62,0],[44,-5],[25,0],[0,-5],[-23,0],[-44,-5]],'#587b98','#3e5a70')
        poly([[-24,-1],[-18,-23],[0,-40],[18,-23],[25,-1]],'#7799ae')
        poly([[0,-5],[0,38],[-4,44],[-12,45],[-16,40]],null,'#4a5049',4)
      } else if(k==='Kartu'){
        rect(-57,-34,114,73,6,'#e6e5cc');rect(-57,-34,114,17,[6,6,0,0],'#2e644e');rect(-48,-9,29,36,2,'#bfd1be');oval(-34,1,6,6,'#728e7c');oval(-34,17,10,8,'#728e7c')
        for(let i=0;i<4;i++)rect(-10,-7+i*8,50-i*5,3,1,'#96aa98')
      } else if(k==='Elektronik'){
        rect(-42,-4,84,45,17,'#cacfc4');rect(-41,-9,84,43,16,'#f4f5ec')
        for(const x of [-23,18]){rect(x,-32,9,32,4,'#dadfd6');oval(x+2,-31,11,9,'#fff');oval(x-2,-32,3,4,'#64726a')}
      } else {
        rect(-19,-37,38,76,10,'#658776');rect(-12,-42,24,13,3,'#344d40')
      }
    }
    paint()
  }, [kind])
  return <canvas className="artwork" ref={ref} role="img" aria-label={label} />
}
