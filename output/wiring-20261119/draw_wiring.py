from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import math

ROOT = Path(__file__).parent
W,H=2400,2460
im=Image.new('RGB',(W,H),'#F3F6FA');d=ImageDraw.Draw(im)
F='C:/Windows/Fonts/'
def font(s,b=False): return ImageFont.truetype(F+('arialbd.ttf' if b else 'arial.ttf'),s)
NAVY='#142B44'; MUTED='#50647B'; RED='#D04444'; BLUE='#2563C3'; GREEN='#147A64'; AMBER='#AE650D'; LINE='#D8E1EA'
def text(x,y,t,s=32,c=NAVY,b=False): d.text((x,y),t,font=font(s,b),fill=c)
def box(x,y,w,h,fill='white',outline=LINE,r=22):d.rounded_rectangle((x,y,x+w,y+h),r,fill=fill,outline=outline,width=2)
def arrow(points,c=BLUE,width=5):
    d.line(points,fill=c,width=width,joint='curve')
    x,y=points[-1];px,py=points[-2];a=math.atan2(y-py,x-px)
    d.polygon([(x,y),(x-18*math.cos(a-.45),y-18*math.sin(a-.45)),(x-18*math.cos(a+.45),y-18*math.sin(a+.45))],fill=c)
def label(x,y,t,s=28,c=MUTED): text(x,y,t,s,c)
def tag(x,y,t,c=BLUE):
    fw=d.textlength(t,font=font(25,True))+34
    box(x,y,fw,42,'#EDF3FA',outline='#EDF3FA',r=12);text(x+17,y+7,t,25,c,True)

text(65,42,'SCENTSTATION',36,BLUE,True)
text(65,92,'ĐI DÂY TẠM KHI CHƯA CÓ PCB',66,NAVY,True)
text(68,177,'ESP32 + 15 module MOSFET + PCF8575 + mạch giảm áp',34,MUTED)
tag(1835,48,'SƠ ĐỒ CHỨC NĂNG')

# Power connections are deliberately separated from control connections.
box(60,250,2280,470)
text(90,277,'1  NGUỒN ĐIỆN',35,NAVY,True)
label(90,327,'Chỉ đấu phía DC 12V • Đo đầu ra giảm áp = 5V trước khi nối ESP32',29)
box(100,392,345,220,'#EDF3FA')
text(125,413,'NGUỒN 12V DC',35,NAVY,True)
text(125,476,'+12V → cầu chì',31,RED,True)
text(125,539,'V− → GND chung',30,MUTED,True)
box(650,390,420,224,'#EDF3FA')
text(675,412,'GIẢM ÁP 12V → 5V',34,NAVY,True)
text(675,475,'IN+ / IN−',31,RED,True)
text(675,536,'OUT+ = 5V / OUT−',30,BLUE,True)
arrow([(445,485),(635,485)],RED)
label(464,443,'+12V, GND',25)
box(1260,390,410,224,'#EAF6F2')
text(1285,414,'ESP32 DEVKIT',35,NAVY,True)
text(1285,476,'5V/VIN ← 5V',31,BLUE,True)
text(1285,539,'GND ← OUT−',31,MUTED,True)
arrow([(1070,535),(1245,535)],BLUE)
label(1090,490,'5V, GND',25)
box(1860,390,375,224,'#EAF6F2')
text(1885,414,'PCF8575',35,NAVY,True)
text(1885,476,'VCC ← ESP 3V3',30,GREEN,True)
text(1885,539,'GND ← GND',30,MUTED,True)
arrow([(1670,485),(1845,485)],GREEN)
label(1686,443,'3V3, GND',25)
text(100,644,'+12V sau cầu chì → đầu nguồn + của module bơm/đèn. GND nguồn → đầu nguồn − của module.',30,RED,True)

box(60,744,2280,258)
text(90,771,'2  PCF8575 & DÂY TÍN HIỆU',35,NAVY,True)
text(100,833,'ESP GPIO16 → SDA',34,GREEN,True)
text(635,833,'ESP GPIO17 → SCL',34,GREEN,True)
text(1170,833,'A0 / A1 / A2 → GND',34,GREEN,True)
text(1820,833,'Địa chỉ: 0x20',33,NAVY,True)
text(100,902,'Kéo lên SDA/SCL về 3V3; kiểm tra module đã có điện trở. GND tín hiệu MOSFET → GND chung.',30,MUTED)
text(100,950,'Số GPIO là số in trên ESP32; không phải số thứ tự chân trên hàng cắm.',28,MUTED)

text(66,1040,'3  CHIA THÀNH 5 CỤM RIÊNG',39,NAVY,True)
text(68,1098,'Mỗi cụm: 1 bơm + 1 đèn + 1 van = 3 module MOSFET. Bơm/đèn: cần module nhận 3,3V, kích HIGH.',29,MUTED)

pumps=[25,18,19,21,22];lights=[26,23,32,33,13];buttons=[27,34,35,36,39]
for i in range(5):
    x=60+i*460;y=1165
    box(x,y,440,653)
    box(x+15,y+15,410,65,NAVY,NAVY,14)
    text(x+142,y+29,f'CỤM {i+1}',34,'white',True)
    box(x+24,y+104,392,133,'#EDF3FA')
    text(x+45,y+119,f'MOS BƠM {i+1}',33,BLUE,True)
    text(x+45,y+170,f'IN/PWM ← GPIO{pumps[i]}',31,NAVY,True)
    box(x+24,y+258,392,133,'#EAF6F2')
    text(x+45,y+273,f'MOS ĐÈN {i+1}',33,GREEN,True)
    text(x+45,y+324,f'IN/PWM ← GPIO{lights[i]}',31,NAVY,True)
    box(x+24,y+412,392,135,'#FFF3DF',outline='#E8C58A')
    text(x+45,y+427,f'MOS VAN {i+1}',33,AMBER,True)
    text(x+45,y+479,'CHƯA CẤP / ĐẤU ĐIỆN',27,AMBER,True)
    text(x+28,y+573,f'NÚT {i+1}: NO → GPIO{buttons[i]}',29,NAVY,True)
    text(x+28,y+615,'COM → GND',29,MUTED)

box(60,1850,1120,356)
text(90,1876,'4  ĐẤU MỘT MODULE BƠM / ĐÈN',33,NAVY,True)
text(95,1936,'Nguồn + của module ← +12V sau cầu chì',31,RED,True)
text(95,1988,'Nguồn − của module ← GND nguồn',31,MUTED,True)
text(95,2040,'OUT+ → dây + của tải; OUT− → dây − của tải',31,NAVY,True)
text(95,2092,'IN/PWM ← GPIO; GND tín hiệu ← ESP GND',31,GREEN,True)
text(95,2152,'Tên / vị trí cọc thực tế phải đối chiếu trên module.',28,MUTED)

box(1200,1850,1140,356)
text(1230,1876,'5  TIẾP ĐIỂM NÚT BẤM',33,NAVY,True)
text(1235,1937,'3V3 → điện trở 10kΩ → NO / GPIO',33,GREEN,True)
text(1235,1990,'COM → GND; nhấn nút sẽ kéo GPIO xuống LOW.',30,NAVY)
text(1235,2042,'GPIO34 / 35 / 36 / 39 cần điện trở kéo lên ngoài.',30,NAVY,True)
text(1235,2094,'Có thể lắp 10kΩ cho cả 5 nút để đồng nhất.',30,MUTED)
text(1235,2150,'Hai dây đèn nút đi riêng qua module MOS đèn.',29,MUTED)

box(60,2230,2280,170,'#FFF3DF',outline='#E8C58A')
text(90,2252,'PHẦN VAN: cần xác nhận mức kích của module và tầng đảo tín hiệu phù hợp.',33,AMBER,True)
text(90,2305,'PCF khởi động ở HIGH: không nối thẳng P00–P04 vào module van kích HIGH. Firmware hiện tại dùng tầng đảo / khóa tải.',29,AMBER)
text(90,2354,'Không đưa dòng bơm qua breadboard • Không ghép nguồn USB và 5V ngoài khi chưa kiểm tra cách ly • Thử từng cụm.',28,AMBER)
text(67,2420,'Bản đấu thử theo linh kiện đã xác nhận • Các ô là khối chức năng, không mô phỏng vị trí chân trên module.',25,MUTED)
dest=ROOT/'ScentStation_di_day_tam_5_cum.png'
im.save(dest,optimize=True)
print(dest.resolve())
print(f'{W} x {H}')
