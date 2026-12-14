"""Minh họa kiểu Fritzing; dây/nhãn sinh xác định từ pad/net FP2, không sinh bằng AI."""
from pathlib import Path
import base64, csv, html, json, sys, zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / '.tmp/revc-parts-update/render-deps'))
import resvg_py

PADS = json.loads((ROOT / '.tmp/iot-hardware/pads.json').read_text())
PLACE = {p['ref']: p for p in json.loads((ROOT / 'output/huong-dan-han-fp2/placement.json').read_text())['items']}
WIRES = []
PATHS = []
RED, BLACK, ORANGE, PURPLE = '#d82430', '#252c35', '#ec871b', '#9b35b4'
BLUE, GREEN, TEAL, GRAY = '#1673c8', '#188a4c', '#009b9c', '#5b6573'
SIGNALS = [BLUE, GREEN, '#dc9a00', '#a147a3', '#a85d22']
esc = lambda s: html.escape(str(s), quote=True)

def data_uri(path):
    return 'data:image/png;base64,' + base64.b64encode(Path(path).read_bytes()).decode()

def render(svg, path, width):
    path.write_bytes(resvg_py.svg_to_bytes(svg_string=svg, width=width, dpi=96))

def assets():
    sheet = data_uri(OUT / 'assets/component-sheet.png')
    crops = {
        'pump': (15, 125, 347, 501), 'valve': (382, 122, 325, 500),
        'button': (730, 150, 290, 450), 'switch': (1038, 165, 340, 410),
        'buck': (1400, 230, 305, 305), 'screen': (1715, 200, 457, 325),
    }
    for name, (x,y,w,h) in crops.items():
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="{x} {y} {w} {h}"><image href="{sheet}" width="2172" height="724"/></svg>'
        render(svg, OUT / f'assets/{name}.png', w * 2)
    # The controller is the existing PCB render, not an AI-generated controller.
    board = data_uri(ROOT / 'output/gerber-fp2-20261213/FP2_3D_top.png')
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="1360" height="1660" viewBox="570 235 1260 1535"><image href="{board}" width="2400" height="2000"/></svg>'
    render(svg, OUT / 'assets/fp2.png', 1360)

class Drawing:
    def __init__(self, name, title, subtitle, width, height):
        self.name,self.w,self.h = name,width,height
        self.svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}"><rect width="100%" height="100%" fill="white"/>']
        self.doc = ET.Element('diagram', name=name, id=name)
        model=ET.SubElement(self.doc,'mxGraphModel',page='1',pageWidth=str(width),pageHeight=str(height),grid='0',background='#ffffff')
        self.root=ET.SubElement(model,'root')
        ET.SubElement(self.root,'mxCell',id='0');ET.SubElement(self.root,'mxCell',id='1',parent='0')
        self.count=1
        self.text(width/2,52,title,34,True,'middle')
        self.text(width/2,91,subtitle,21,False,'middle',GRAY)
        self.line([(45,115),(width-45,115)],'#dbe1e8',2)
    def cell(self,style,x,y,w,h,value=''):
        self.count+=1
        c=ET.SubElement(self.root,'mxCell',id=f'{self.name}-{self.count}',parent='1',vertex='1',value=value,style=style)
        ET.SubElement(c,'mxGeometry',x=str(x),y=str(y),width=str(w),height=str(h),attrib={'as':'geometry'})
        return c
    def text(self,x,y,text,size=21,bold=False,anchor='start',color='#182535'):
        self.svg.append(f'<text x="{x}" y="{y}" font-family="Arial" font-size="{size}" font-weight="{700 if bold else 400}" text-anchor="{anchor}" fill="{color}" paint-order="stroke" stroke="white" stroke-width="5" stroke-linejoin="round">{esc(text)}</text>')
        w=max(100,len(str(text))*size*.68+20);h=size*1.6
        xx=x-w/2 if anchor=='middle' else x-w if anchor=='end' else x
        align={'start':'left','end':'right','middle':'center'}[anchor]
        self.cell(f'text;html=0;whiteSpace=wrap;align={align};verticalAlign=middle;fontFamily=Arial;fontSize={size};fontStyle={1 if bold else 0};fontColor={color};fillColor=none;strokeColor=none;',xx,y-size*1.18,w,h,str(text))
    def rect(self,x,y,w,h,fill,stroke='#354452',radius=5):
        self.svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{radius}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
        self.cell(f'rounded={1 if radius else 0};fillColor={fill};strokeColor={stroke};strokeWidth=2;',x,y,w,h)
    def dot(self,x,y,r=5,color=BLACK):
        self.svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{color}" stroke="white" stroke-width="1"/>')
        self.cell(f'ellipse;fillColor={color};strokeColor=#ffffff;strokeWidth=1;',x-r,y-r,r*2,r*2)
    def terminal(self,x,y,label=None,color=BLACK,anchor='start'):
        self.svg.append(f'<circle cx="{x}" cy="{y}" r="6" fill="white" stroke="{color}" stroke-width="3"/>')
        self.cell(f'ellipse;fillColor=#ffffff;strokeColor={color};strokeWidth=3;',x-6,y-6,12,12)
        if label:self.text(x+(12 if anchor=='start' else -12),y-12,label,18,False,anchor,color)
    def line(self,points,color=BLACK,width=4,dash=False,halo=False):
        s=' '.join(f'{x},{y}' for x,y in points)
        if halo:self.svg.append(f'<polyline points="{s}" fill="none" stroke="white" stroke-width="{width+5}" stroke-linejoin="round" stroke-linecap="round"/>')
        self.svg.append(f'<polyline points="{s}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round"'+(' stroke-dasharray="9 7"' if dash else '')+'/>')
        self.count+=1
        c=ET.SubElement(self.root,'mxCell',id=f'{self.name}-{self.count}',parent='1',edge='1',value='',style=f'endArrow=none;startArrow=none;strokeColor={color};strokeWidth={width};rounded=0;dashed={1 if dash else 0};'+('jumpStyle=gap;jumpSize=9;' if halo else ''))
        g=ET.SubElement(c,'mxGeometry',relative='1',attrib={'as':'geometry'})
        ET.SubElement(g,'mxPoint',x=str(points[0][0]),y=str(points[0][1]),attrib={'as':'sourcePoint'})
        ET.SubElement(g,'mxPoint',x=str(points[-1][0]),y=str(points[-1][1]),attrib={'as':'targetPoint'})
        if len(points)>2:
            a=ET.SubElement(g,'Array',attrib={'as':'points'})
            for x,y in points[1:-1]:ET.SubElement(a,'mxPoint',x=str(x),y=str(y))
    def image(self,asset,x,y,w,h):
        uri=data_uri(OUT / f'assets/{asset}.png')
        self.svg.append(f'<image x="{x}" y="{y}" width="{w}" height="{h}" href="{uri}" preserveAspectRatio="none"/>')
        drawio_uri=uri.replace(';base64,',',')
        self.cell(f'shape=image;imageAspect=0;aspect=fixed;image={drawio_uri};',x,y,w,h)
    def wire(self,ident,a,b,net,points,color):
        WIRES.append(dict(Sheet=self.name,Wire=ident,From=a,To=b,Net=net,Color=color))
        PATHS.append((self.name,ident,net,points))
        self.line(points,color,4,halo=True)
        self.terminal(*points[0],color=color);self.terminal(*points[-1],color=color)
    def board(self,x,y,w=680,title=True):
        self.image('fp2',x,y,w,w*166/136)
        if title:self.text(x+w/2,y-20,'EXISTING REV C / FP2 + ESP32',24,True,'middle')
        def pad(ref,pin):
            p=next(p for p in PLACE[ref]['pads'] if p['number']==str(pin))
            return x+p['x']*w/136,y+p['y']*w/136
        return pad
    def footer(self,lines):
        yy=self.h-34-30*(len(lines)-1)
        self.line([(45,yy-28),(self.w-45,yy-28)],'#dbe1e8',2)
        for line in lines:self.text(55,yy,line,19);yy+=30
    def save(self):
        svg=''.join(self.svg)+'</svg>'
        (OUT / (self.name+'.svg')).write_text(svg,encoding='utf-8')
        render(svg,OUT/(self.name+'.png'),self.w*2)
        doc=ET.Element('mxfile',host='app.diagrams.net',compressed='false');doc.append(self.doc)
        ET.ElementTree(doc).write(OUT/(self.name+'.drawio'),encoding='utf-8',xml_declaration=True)
        return self.doc

def fp(ref,pin):return f'FP2:{ref}.{pin}'
def net(ref,pin):return PADS[ref]['pads'][str(pin)]

def power():
    d=Drawing('W01-power-controller','W01 — ScentStation: power, FP2 controller and PCF8575','Illustrated point-to-point wiring • FP2 PCB unchanged • terminal numbers identify each conductor',2400,1600)
    pad=d.board(750,410,title=False)
    d.text(1090,1285,'EXISTING REV C / FP2 + ESP32',24,True,'middle')
    # DC source: only the low-voltage side is in scope.
    d.rect(80,250,300,185,'#d7dce0','#4c5860',12)
    for k in range(8):d.rect(100+k*31,272,18,35,'#7b858c','#7b858c',3)
    d.text(230,350,'12 V DC SUPPLY',25,True,'middle')
    d.text(230,390,'regulated output',19,False,'middle')
    for i,(pin,c,yy,lab) in enumerate([(1,RED,470,'+12 V'),(2,BLACK,510,'GND')]):
        a=(220+i*65,435);b=pad('J12',pin);track=335+i*23
        approach=b[1]+(-28 if i==0 else 28)
        d.wire(f'PW{i+1}',f'PS1:{lab}',fp('J12',pin),net('J12',pin),[a,(a[0],550+i*25),(450+i*25,550+i*25),(450+i*25,track),(1490+i*20,track),(1490+i*20,approach),(b[0],approach),b],c)
        d.text(a[0],465,lab,18,True,'middle',c)
    b=pad('J12',1);d.text(b[0]-5,b[1]+46,'J12: .1 = +12V_IN / .2 = GND',18,True,'end')
    d.text(1040,1220,'F1 (5 A) and all MOSFET stages are already on FP2.',19,False,'middle')
    # PCF harness, all ten wires shown individually.
    d.rect(1780,370,505,520,'#126980','#164754',14)
    d.rect(1970,480,150,245,'#27303a','#111820',3)
    for k in range(10):
        d.rect(1956,491+k*22,14,8,'#c6c9c9','#c6c9c9',0)
        d.rect(2120,491+k*22,14,8,'#c6c9c9','#c6c9c9',0)
    d.text(2030,405,'PCF8575 MODULE',25,True,'middle')
    d.text(2030,858,'3.3 V • I²C address 0x20',21,True,'middle')
    names=['VCC / 3V3','GND','SDA','SCL','P00','P01','P02','P03','P04','P05 / READY']
    cols=[PURPLE,BLACK,BLUE,GREEN,'#b35b30','#9b35b4','#ce9300','#247a9b','#437e3b','#b34c78']
    for i,(name,c) in enumerate(zip(names,cols),1):
        a=pad('JPCF1',i);b=(1780,440+(i-1)*38);yy=180+(i-1)*13;xx=1550+(i-1)*15
        d.wire(f'C{i:02}',fp('JPCF1',i),f'PCF1:{name.split(" /")[0]}',net('JPCF1',i),[a,(a[0],yy),(xx,yy),(xx,b[1]),b],c)
        d.text(1800,b[1]+7,name,20,True)
        d.text(a[0],a[1]+25,str(i),12,True,'middle')
    d.text(1040,470,'JPCF1: pins 1 → 10',19,True,'middle')
    d.text(2030,926,'P11–P15 bottle switches: W04',21,False,'middle')
    d.text(2030,958,'P06 / P10 doors: W04',21,False,'middle')
    # Buck converter: terminal functions deliberately not an assumed module footprint.
    d.image('buck',1815,1080,250,250)
    d.text(1940,1050,'12 V → 5 V BUCK',25,True,'middle')
    for i,(ref,pin,label,yy,c,drct) in enumerate([
      ('JBUCKIN1',1,'IN+',1110,RED,'out'),('JBUCKIN1',2,'IN−',1160,BLACK,'out'),
      ('J5',1,'OUT+ 5.0 V',1240,ORANGE,'in'),('J5',2,'OUT−',1290,BLACK,'in')]):
        a=pad(ref,pin);b=(1760,yy);xx=1520+i*33
        approach=a[1]+(-25 if pin==1 else 25)
        d.wire(f'BK{i+1}',fp(ref,pin),f'BUCK:{label}',net(ref,pin),[a,(a[0],approach),(xx,approach),(xx,yy),b],c)
        d.text(1780,yy-10,label,19,True)
    d.text(1230,583,'JBUCKIN1 .1 / .2',17,True,'end')
    d.text(1230,643,'J5 .1 / .2',17,True,'end')
    d.text(1240,1100,'JP5 links 5V_EXT → 5V.',20,True,'middle')
    d.text(1240,1133,'Remove JP5 for USB power.',19,False,'middle')
    # NC path remains distinct from the two door status inputs.
    a=pad('JSTOP1',1);b=pad('JSTOP1',2)
    for i,p in enumerate([a,b]):
        target=(1540+i*75,1010)
        d.wire(f'ST{i+1}',fp('JSTOP1',i+1),f'S0:{"COM" if i==0 else "NC"}',net('JSTOP1',i+1),[p,(p[0],950+i*17),(target[0],950+i*17),target],GRAY)
    d.line([(1540,1010),(1540,1030),(1615,1030),(1615,1010)],GRAY)
    d.text(1575,1070,'S0: existing NC path',18,True,'middle')
    # Android uses its own correctly rated adapter; no invented GPIO/USB link to FP2.
    d.image('screen',80,1100,420,299)
    d.text(290,1070,'ANDROID 10.1" KIOSK',25,True,'middle')
    d.rect(540,1300,160,85,'#333c47','#17202b',12)
    d.text(620,1336,'Display',20,True,'middle')
    d.text(620,1364,'adapter',20,False,'middle')
    d.wire('DS1','DISPLAY_ADAPTER:+','DISPLAY:DC+', 'DISPLAY_RATED_DC',[(540,1325),(520,1325),(520,1415),(250,1415),(250,1395)],RED)
    d.wire('DS2','DISPLAY_ADAPTER:−','DISPLAY:DC−', 'DISPLAY_RETURN',[(540,1360),(535,1360),(535,1435),(275,1435),(275,1395)],BLACK)
    d.text(310,1000,'Network connection via the application backend;',20,False,'middle')
    d.text(310,1030,'the display has no direct GPIO wiring to FP2.',20,False,'middle')
    d.footer(['Red: +12 V • orange: +5 V • purple: +3.3 V • black: GND • blue/green: I²C. All power shown is DC.',
      'Module terminals are laid out by function; follow the printed labels on the installed module. FP2 image is from the existing PCB render.',
      'Display adapter voltage follows its actual rating. Door contacts are not substitutes for the JSTOP1 NC interlock.'])
    return d.save()

def loads():
    d=Drawing('W02-five-pumps-valves','W02 — ScentStation: five pumps and five solenoid valves','Every load has its own +12V_LOAD wire and MOSFET-switched return • terminal .2 is not permanent GND',2800,1960)
    pad=d.board(1040,390,680)
    for n in range(1,6):
        yy=155+(n-1)*325
        # Pump terminals coincide with the two visible lugs of the illustration.
        d.image('pump',145,yy+22,170,245)
        d.text(230,yy,'PUMP '+str(n),25,True,'middle')
        for pin,c,dx in [(1,RED,209),(2,BLUE,253)]:
            target=(dx,yy+253);a=pad('JPUMP'+str(n),pin)
            route_y=650+(n-1)*34+(pin-1)*13;xx=675+(n-1)*45+(pin-1)*13
            arrival=target[1]+42+(pin-1)*12
            d.wire(f'P{n}/{pin}',fp('JPUMP'+str(n),pin),f'PUMP{n}:{"+" if pin==1 else "−"}',net('JPUMP'+str(n),pin),[a,(a[0],route_y),(xx,route_y),(xx,arrival),(target[0],arrival),target],c)
        d.text(375,yy+135,f'JPUMP{n}.1 → +',20,True)
        d.text(375,yy+168,f'JPUMP{n}.2 → −',20,True, color=BLUE)
        d.text(375,yy+201,f'GPIO {[25,18,19,21,22][n-1]} / DRAIN{n}',18)
        # Valves are wired to output drains 6..10, not to the expander directly.
        d.image('valve',2400,yy+22,180,260)
        d.text(2490,yy,'VALVE '+str(n),25,True,'middle')
        for pin,c,dx in [(1,RED,2470),(2,GREEN,2507)]:
            target=(dx,yy+265);a=pad('JVALVE'+str(n),pin)
            route_y=a[1]+25+(n-1)*22+(pin-1)*9;xx=1960+(n-1)*45+(pin-1)*13
            arrival=target[1]+42+(pin-1)*12
            d.wire(f'V{n}/{pin}',fp('JVALVE'+str(n),pin),f'VALVE{n}:{"+" if pin==1 else "−"}',net('JVALVE'+str(n),pin),[a,(a[0],route_y),(xx,route_y),(xx,arrival),(target[0],arrival),target],c)
        d.text(2350,yy+135,f'JVALVE{n}.1 → +',20,True,'end')
        d.text(2350,yy+168,f'JVALVE{n}.2 → −',20,True,'end',GREEN)
        d.text(2350,yy+201,f'PCF P0{n-1} / DRAIN{n+5}',18,False,'end')
        for ref in ['JPUMP'+str(n),'JVALVE'+str(n)]:
            a=pad(ref,1);d.text(a[0]+10,a[1]-25,ref,15,True,'middle')
    d.text(1380,1790,'FP2 includes the switching stages and flyback components.',23,True,'middle')
    d.footer(['Red = +12V_LOAD; blue = pump switched return; green = valve switched return. .1/.2 refer to numbered FP2 connector terminals.',
      'Crossings without junction dots are not connections. The component drawings are generic; use the load polarity markings when present.',
      'Wiring verified against FP2 pad/net data. This drawing does not claim that the hardware has been bench-tested.'])
    return d.save()

def buttons():
    d=Drawing('W03-five-illuminated-buttons','W03 — ScentStation: five illuminated pushbuttons','Each button contains two separate circuits: COM/NO dry contact and +/− indicator LED',2800,1860)
    pad=d.board(1070,380,680)
    gpios=[27,34,35,36,39]
    for n in range(1,6):
        yy=170+(n-1)*292
        d.image('button',160,yy+10,160,248)
        d.text(240,yy-10,f'BUTTON {n} + LIGHT {n}',23,True,'middle')
        # Functional terminal breakout: not a claim about the selected switch SKU's lug order.
        for k,(label,ref,pin,c) in enumerate([
          ('LED+','JLIGHT'+str(n),1,RED),('LED−','JLIGHT'+str(n),2,PURPLE),
          ('COM','JBTN'+str(n),1,BLACK),('NO','JBTN'+str(n),2,TEAL)]):
            target=(450,yy+38+k*43);a=pad(ref,pin)
            d.terminal(*target,label,color=c)
            d.line([(320,yy+115),(370,yy+115),(370,target[1]),target],GRAY,1.5,dash=True)
            if ref.startswith('JLIGHT'):
                track=1280+(n-1)*32+(pin-1)*12;xx=725+(n-1)*42+(pin-1)*12
                pts=[a,(a[0],track),(xx,track),(xx,target[1]),target]
            else:
                xx=850+(n-1)*24+(pin-1)*10
                pts=[a,(xx,a[1]),(xx,target[1]),target]
            d.wire(f'B{n}/{k+1}',fp(ref,pin),f'BUTTON{n}:{label}',net(ref,pin),pts,c)
        d.text(505,yy+35,f'JLIGHT{n}.1',18,True)
        d.text(505,yy+78,f'JLIGHT{n}.2',18,True)
        d.text(505,yy+121,f'JBTN{n}.1 / GND',18,True)
        d.text(505,yy+164,f'JBTN{n}.2 / GPIO{gpios[n-1]}',18,True)
    d.text(2040,310,'CONTACT WIRING',25,True)
    for i,line in enumerate(['COM → JBTNn.1 (GND)','NO → JBTNn.2 (GPIO)','NC is left unconnected.','Pressed = GPIO connected to GND.']):d.text(2040,360+i*39,line,22)
    d.text(2040,600,'INDICATOR WIRING',25,True)
    for i,line in enumerate(['LED+ → JLIGHTn.1 (+12V_LOAD)','LED− → JLIGHTn.2 (switched return)','Use the existing compatible 12 V indicator.','Do not connect 12 V to a JBTN input.']):d.text(2040,650+i*39,line,22)
    d.text(2040,900,'GPIO MAP — SLOT 1 → 5',25,True)
    for i,line in enumerate(['Contact: 27, 34, 35, 36, 39','Indicator: 26, 23, 32, 33, 13','Light output drains: 11, 12, 13, 14, 15']):d.text(2040,950+i*39,line,22)
    d.footer(['The four labeled terminals beside each illustration are a functional breakout, not the physical lug order of an unverified button model.',
      'Identify the actual COM/NO and LED terminals on the installed button. Thin dashed lines identify the same device; colored solid lines are conductors.',
      'Contact and indicator circuits remain electrically separate. All five connector pairs are on the existing FP2 PCB.'])
    return d.save()

def contacts():
    d=Drawing('W04-five-bottle-switches','W04 — ScentStation: five bottle-presence switches','Bare lever microswitches • NO → PCF input • COM → GND • one 10 kΩ pull-up to 3.3 V for each bottle',2600,2800)
    # Logical placement of module pins avoids inventing the footprint of an unselected module.
    d.rect(100,245,470,2260,'#126980','#164754',12)
    d.rect(245,780,170,360,'#27303a','#111820',4)
    for k in range(14):
        d.rect(232,791+k*24,13,8,'#c6c9c9','#c6c9c9',0)
        d.rect(415,791+k*24,13,8,'#c6c9c9','#c6c9c9',0)
    d.text(335,292,'PCF8575',30,True,'middle')
    d.text(335,328,'3.3 V • 0x20',23,True,'middle')
    d.text(335,2405,'P00–P05 → FP2 JPCF1',20,True,'middle')
    d.text(335,2442,'see W01',20,False,'middle')
    vcc=(570,360);gnd=(570,2470)
    d.wire('BS-VCC','PCF1:VCC','X3V3:common','3V3',[vcc,(830,360),(830,1900)],PURPLE)
    d.text(540,347,'VCC / 3V3',20,True,'end')
    d.text(860,350,'3.3 V distribution',21,True,color=PURPLE)
    # Common return, with explicit junction dots only on the return rail.
    d.wire('BS-GND','PCF1:GND','XG:common','GND',[gnd,(2380,2470),(2380,450)],BLACK)
    d.text(2400,415,'GND',21,True,color=BLACK)
    d.text(540,2460,'GND',20,True,'end')
    for i,pin in enumerate(['P11','P12','P13','P14','P15','P06','P10']):
        y=610+i*300;bottle=i<5;ident=f'S{i+1}' if bottle else f'DS{i-4}'
        d.text(540,y-14,pin,24,True,'end')
        sig=(570,y);no=(1810,y);com=(2200,y)
        c=SIGNALS[i] if bottle else TEAL
        d.wire(ident+'/SIG','PCF1:'+pin,ident+':'+('NO' if bottle else 'CONTACT'),pin,[sig,no],c)
        d.wire(ident+'/GND',ident+':'+('COM' if bottle else 'RETURN'),'XG:common','GND',[com,(2380,y)],BLACK)
        d.dot(2380,y)
        if bottle:
            # The pull-up joins only its own input, not the other input conductors.
            ry=y-88
            d.line([(830,ry),(1090,ry)],PURPLE,4);d.dot(830,ry,color=PURPLE)
            d.rect(1090,ry-13,92,26,'#ead4a0','#81643b',3)
            for xx,cc in [(1105,'#936631'),(1123,'#1a2029'),(1141,'#e79b2b'),(1162,'#b9a34c')]:d.rect(xx,ry-13,6,26,cc,cc,0)
            d.line([(1182,ry),(1340,ry),(1340,y)],PURPLE,4)
            d.dot(1340,y,color=c)
            WIRES.extend([
              dict(Sheet=d.name,Wire=ident+'/R+',From='X3V3:common',To=f'R{i+1}:1',Net='3V3',Color=PURPLE),
              dict(Sheet=d.name,Wire=ident+'/R-',From=f'R{i+1}:2',To='PCF1:'+pin,Net=pin,Color=c)])
            d.text(1135,ry-27,f'R{i+1} 10 kΩ',20,True,'middle')
            d.image('switch',1900,y-245,240,220)
            d.text(1870,y-190,f'BOTTLE {i+1} — LEVER SWITCH',23,True,'end')
            # Show the NO contact open (bottle removed) without inventing a SKU's lug order.
            d.line([no,(1920,y)],GRAY,2)
            d.line([com,(2050,y),(1955,y-18)],GRAY,2)
            d.terminal(1920,y,color=GRAY);d.terminal(2050,y,color=GRAY)
            d.text(1810,y+34,'NO',19,True,'middle');d.text(2200,y+34,'COM',19,True,'middle')
            d.text(1995,y+58,'NC: unused • bottle presses the lever',18,False,'middle')
        else:
            # Door contacts are the existing closed-to-GND status inputs; not JSTOP1.
            d.rect(1850,y-40,115,65,'#e3e8ed','#6c7987',8)
            d.rect(2030,y-40,115,65,'#e3e8ed','#6c7987',8)
            d.line([no,(1850,y)],c,4);d.line([(2145,y),com],BLACK,4)
            d.line([(1965,y-7),(2030,y-7)],GRAY,2,dash=True)
            d.text(1995,y-67,f'DOOR {i-4}: contact closed when shut',22,True,'middle')
    d.text(1100,2540,'Bottle present: NO closes to COM → input LOW.',24,True)
    d.text(1100,2580,'Bottle removed / open wire: input HIGH → absent.',23)
    d.text(1100,2620,'P11–P15 are bits 9–13. P06/P10 keep their existing door roles.',22)
    d.text(100,2550,'P07: retain the installed buzzer driver.',20)
    d.text(100,2590,'Do not connect a buzzer load directly to PCF.',19)
    d.footer(['Pin locations on the PCF and switch illustrations are functional, not an assumed manufacturer pin order. Match the printed pin names.',
      'White gaps at wire crossings mean no connection. Solid dots mark junctions. R1–R5 are external pull-ups; no FP2 PCB traces change.',
      'Bottle presence is a contact measurement, not remaining volume and not pump/valve electrical feedback.'])
    return d.save()

def main():
    assets()
    pages=[power(),loads(),buttons(),contacts()]
    # Validate every board-side wire against the pad/net data extracted from the existing PCB.
    for row in WIRES:
        for endpoint in [row['From'],row['To']]:
            if endpoint.startswith('FP2:'):
                ref,pin=endpoint[4:].rsplit('.',1)
                assert PADS[ref]['pads'][pin] == row['Net'],row
    assert len({row['Wire'] for row in WIRES}) == len(WIRES)
    # Different electrical nets must not be drawn on top of one another along a segment.
    for i,(sheet,ident,net_name,points) in enumerate(PATHS):
        for other_sheet,other_id,other_net,other_points in PATHS[i+1:]:
            if sheet != other_sheet or net_name == other_net: continue
            for a,b in zip(points,points[1:]):
                for c,e in zip(other_points,other_points[1:]):
                    vertical = abs(a[0]-b[0]) < .01 and abs(c[0]-e[0]) < .01 and abs(a[0]-c[0]) < .01
                    horizontal = abs(a[1]-b[1]) < .01 and abs(c[1]-e[1]) < .01 and abs(a[1]-c[1]) < .01
                    if not (vertical or horizontal):continue
                    axis=1 if vertical else 0
                    overlap=min(max(a[axis],b[axis]),max(c[axis],e[axis]))-max(min(a[axis],b[axis]),min(c[axis],e[axis]))
                    assert overlap <= 1,(sheet,'overlapping nets',ident,other_id,overlap)
    doc=ET.Element('mxfile',host='app.diagrams.net',compressed='false')
    for page in pages:doc.append(page)
    ET.ElementTree(doc).write(OUT/'ScentStation-illustrated-wiring.drawio',encoding='utf-8',xml_declaration=True)
    with (OUT/'wire-schedule.csv').open('w',encoding='utf-8-sig',newline='') as f:
        wr=csv.DictWriter(f,fieldnames=['Sheet','Wire','From','To','Net','Color']);wr.writeheader();wr.writerows(WIRES)
    print(f'Saved {len(pages)} illustrated sheets; {len(WIRES)} wire branches; all FP2 terminals validated.')

if __name__ == '__main__': main()
