from pathlib import Path
import json,sys,html
sys.path.insert(0,str(Path('.tmp/revc-parts-update/render-deps').resolve()))
import resvg_py
out=Path('output/huong-dan-han-fp2');items=json.loads((out/'placement.json').read_text())['items'];esc=lambda s:html.escape(str(s))
def save(name,s):
 (out/(name+'.svg')).write_text(s,encoding='utf-8');(out/(name+'.png')).write_bytes(resvg_py.svg_to_bytes(svg_string=s,width=2100,dpi=96))
p=['<svg xmlns="http://www.w3.org/2000/svg" width="2050" height="1890" viewBox="0 0 2050 1890"><rect width="2050" height="1890" fill="#edf3f8"/><style>text{font-family:Arial;fill:#173047}.l{paint-order:stroke;stroke:white;stroke-width:4px;stroke-linejoin:round}</style>']
def t(x,y,s,size=21,color=None):p.append(f'<text x="{x}" y="{y}" font-size="{size}"'+(f' style="fill:{color}"' if color else '')+f'>{esc(s)}</text>')
t(45,48,'BẢN ĐỒ ĐẦU NỐI FP2 — NHÌN TỪ MẶT LINH KIỆN',34)
t(45,85,'Vị trí chân lấy từ PCB. Giữ đúng chiều hình; không lật gương.',24)
p.append('<g transform="translate(50 125) scale(10)"><rect width="136" height="166" rx="2" fill="#17634d" stroke="#123f36" stroke-width=".8"/>')
for i in items:
 x,y,w,h=i['box'];ref=i['ref'];conn=ref.startswith(('JPUMP','JVALVE','JLIGHT','JBTN','JESP')) or ref in ['J12','J5','JBUCKIN1','JSTOP1','JPCF1','JP5']
 fill='#299b70' if conn and not ref.startswith('JESP') else '#222e37' if ref.startswith(('U','Q','JESP')) else '#9b825e'
 p.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx=".3" fill="{fill}" stroke="#b1c0b1" stroke-width=".12"/>')
 for pad in i['pads']:
  px,py=pad['x'],pad['y'];n=pad['number'];p.append(f'<circle cx="{px}" cy="{py}" r="{.85 if conn else .4}" fill="#dfbd6d"/>')
  if conn:
   label=n
   if ref.startswith(('JPUMP','JVALVE','JLIGHT')) or ref in ['J12','J5','JBUCKIN1']:label='+' if n=='1' else '−'
   p.append(f'<text x="{px}" y="{py+.5}" font-size="1.5" font-weight="bold" text-anchor="middle" style="fill:#122738">{label}</text>')
 if conn and not ref.startswith('JESP'):
  if ref.startswith('JBTN'):
   p.append(f'<text x="{x+4}" y="{y+2.5}" font-size="1.8" style="fill:white">{ref}</text>')
  elif ref not in ['JPCF1','JSTOP1','JP5']:
   p.append(f'<text x="{x+w/2}" y="{y+h+2.3}" font-size="1.9" font-weight="bold" text-anchor="middle" style="fill:white">{ref}</text>')
  else:p.append(f'<text x="{x}" y="{y-1.5}" font-size="1.9" style="fill:white">{ref}</text>')
 if ref in ['F1','C5','C12','U6']:
  p.append(f'<text x="{x+w/2}" y="{y+h/2}" font-size="2" text-anchor="middle" style="fill:white">{ref}</text>')
p.append('</g>')
x=1450
t(x,150,'NHẬN DIỆN CHIỀU BO',27)
for k,line in enumerate(['ESP32 / socket: phía trái trên.','Cầu chì F1: góc phải trên.','Ba hàng domino phía dưới:','Hàng 1: BƠM 1 → 5','Hàng 2: VAN 1 → 5','Hàng 3: ĐÈN NÚT 1 → 5','Mỗi hàng: kênh 1 bên trái.']):t(x,195+k*36,line,23)
t(x,495,'CỰC NGUỒN THEO HÌNH',26)
for k,line in enumerate(['J12: trái GND | phải +12 V','JBUCKIN1: trái + | phải GND','→ vào IN+ / IN− của buck','J5: trái +5 V | phải GND','← từ OUT+ / OUT− của buck','Bơm / van / đèn: trái +, phải −']):t(x,540+k*36,line,22)
t(x,805,'JPCF1: ĐẾM TỪ TRÁI → PHẢI',24)
for k,line in enumerate(['1: 3V3     2: GND','3: SDA     4: SCL','5: P00      6: P01','7: P02      8: P03','9: P04    10: P05']):t(x,850+k*35,line,23)
t(x,1080,'NÚT NHẤN: JBTN1 → JBTN5',24)
for k,line in enumerate(['Nằm dọc mép trái, từ trên xuống.','Chân 1 → COM; chân 2 → NO.','Không cấp 12 V vào JBTN.','Đèn nút đấu riêng tại JLIGHT.']):t(x,1125+k*36,line,22)
t(x,1320,'JP5 / JSTOP1',26)
for k,line in enumerate(['JP5: tháo trước khi cắm USB.','JSTOP1: nối qua tiếp điểm NC.','Không nối JSTOP1 vào nguồn.','ESP32: đối chiếu 3V3 / VIN / GND','trước khi cắm; không đoán chiều.']):t(x,1365+k*36,line,22)
t(50,1840,'Hình mô phỏng theo tọa độ FP2; hình dạng thân linh kiện được giản lược. Ngắt nguồn khi đấu dây.',24)
p.append('</svg>');save('Ban_do_dau_noi_FP2',''.join(p))
# Functional wiring, drawn explicitly with two conductors per power/load pair.
p=['<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1340" viewBox="0 0 1800 1340"><rect width="1800" height="1340" fill="#f1f5f9"/><style>text{font-family:Arial;fill:#142f45}.wire{fill:none;stroke-width:5;stroke-linejoin:round;stroke-linecap:round}</style>']
def box(x,y,w,h,title,color='#fff'):
 p.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="16" fill="{color}" stroke="#6b8497" stroke-width="2"/>');t(x+18,y+36,title,24)
def wire(points,color):p.append(f'<polyline points="{points}" class="wire" stroke="{color}"/>')
t(35,45,'MÔ PHỎNG THIẾT BỊ VÀ LUỒNG DÂY — BO FP2',34)
t(35,82,'Đỏ: +12 V / dương tải   •   Cam: +5 V   •   Đen: GND   •   Xanh: dây âm tải qua MOSFET',22)
box(40,145,290,200,'NGUỒN DC 12 V','#fff0e9');t(65,220,'+12 V',25);t(65,277,'GND / âm',25)
box(430,145,400,200,'MODULE BUCK 12 V → 5 V','#fff6e4');t(450,220,'IN+',23);t(450,278,'IN−',23);t(710,220,'OUT+',23);t(710,278,'OUT−',23)
box(430,430,570,640,'PCB FP2','#d9efe3')
t(455,515,'J12.1  +12 V → cầu chì F1 → 12V_LOAD',22);t(455,565,'J12.2  GND',22)
t(455,640,'JBUCKIN1.1 → buck IN+',22);t(455,690,'JBUCKIN1.2 → buck IN−',22)
t(455,780,'J5.1 ← buck OUT+ 5,0 V',22);t(455,830,'J5.2 ← buck OUT−',22)
t(455,925,'ESP32 cắm trên socket của bo.',22);t(455,972,'JP5 gắn khi chạy nguồn ngoài.',22);t(455,1018,'Tháo JP5 trước khi cắm USB.',22)
wire('315,215 365,215 365,505 430,505','#db3939');wire('315,275 345,275 345,555 430,555','#263445')
wire('430,630 390,630 390,210 430,210','#db3939');wire('430,680 375,680 375,270 430,270','#263445')
wire('830,210 1040,210 1040,770 1000,770','#ec8c18');wire('830,270 1020,270 1020,820 1000,820','#263445')
box(1190,145,555,175,'BƠM n — DC 12 V','#e2efff');t(1210,218,'JPUMPn.1 → dây + bơm',23);t(1210,265,'JPUMPn.2 → dây − bơm',23)
box(1190,360,555,175,'VAN n — DC 12 V','#e2efff');t(1210,433,'JVALVEn.1 → dây + van',23);t(1210,480,'JVALVEn.2 → dây − van',23)
box(1190,575,555,215,'NÚT n CÓ ĐÈN 12 V','#e2efff');t(1210,645,'JLIGHTn.1 → LED+   /   .2 → LED−',22);t(1210,696,'JBTNn.1 → COM   /   .2 → NO',22);t(1210,745,'Tiếp điểm nút tách riêng phần đèn.',21)
for yy,xx in [(210,1080),(425,1100),(640,1120)]:
 wire(f'1000,{yy+260 if yy<500 else yy} {xx},{yy+260 if yy<500 else yy} {xx},{yy} 1190,{yy}','#db3939')
 wire(f'1000,{yy+285 if yy<500 else yy+25} {xx+12},{yy+285 if yy<500 else yy+25} {xx+12},{yy+35} 1190,{yy+35}','#177da2')
wire('1000,720 1160,720 1160,690 1190,690','#8c53b7');wire('1000,745 1175,745 1175,725 1190,725','#8c53b7')
box(1190,835,555,235,'MODULE PCF8575 NGOÀI','#f0e8ff');t(1210,905,'JPCF1: 3V3, GND, SDA, SCL',22);t(1210,950,'và P00…P05 theo bảng bản đồ bo.',22);t(1210,995,'Nguồn 3,3 V; địa chỉ 0x20.',22)
wire('1000,870 1130,870 1130,920 1190,920','#8c53b7')
box(40,1100,1705,195,'CÁCH ĐỌC VÀ KIỂM TRA TRƯỚC KHI CẤP NGUỒN')
t(60,1170,'Hình chức năng, không biểu thị vị trí domino. n = 1…5: nối bơm, van, nút cùng số kênh.',23)
t(60,1212,'Dây xanh là âm tải đóng/ngắt trên bo: không nối tắt về GND. Đo buck đúng 5,0 V trước khi nối J5.',23)
t(60,1254,'JSTOP1 nối qua tiếp điểm thường đóng NC; không đưa nguồn vào. Rút điện khi đấu, thử một kênh trước.',23)
p.append('</svg>');save('Mo_phong_thiet_bi_noi_day_FP2',''.join(p))
