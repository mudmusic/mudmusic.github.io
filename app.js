
/* 首屏骨架（构建时由 gen_boot.py 生成、build_site.py 插在 .wrap 前面）在这里摘掉。
一是让下面所有 getElementById / querySelector 只认真 DOM，不和骨架里的同名 id 抢；
二是摘除与首次渲染在同一次任务里跑完，浏览器只画一帧，看不到中间的空场。 */
(function(){ var b = document.getElementById('boot'); if (b && b.parentNode) b.parentNode.removeChild(b); })();
/* ===== 歌单的独立滚动区：列表在这块里面滚，外面的页面只负责把 hero 送走 ===== */
function scEl(){ return document.getElementById('paneScroll'); }
function scTop(){ const el = scEl(); return el ? el.scrollTop : (window.scrollY || window.pageYOffset || 0); }
function absTop(el){
if(!el) return 0;
if(typeof docScroll === 'function' && docScroll()) return el.getBoundingClientRect().top + (window.pageYOffset || 0);
const p = scEl();
if(!p) return el.getBoundingClientRect().top + (window.scrollY || 0);
return el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop;
}
/* 吸顶元素在文档里的「本来的」纵向位置不好直接读：吸住以后 Chrome 的 offsetTop
和 rect.top 都跟着 sticky 位移走（量到的永远是 18）。固定区下面紧跟着 .pane，
它在文档流里、不受 sticky 影响，所以用「面板的文档位置 - 固定区高度」反推，
再让出 --tbhp，就得到「固定区刚好吸到视口顶」那一刻的页面滚动位置 */
/* v99：--tbhp 现在是真正的 0px（顶上没有要让位的胶囊了）。
老代码里到处写 `parseFloat(--tbhp) || 18` 兜底 —— 0 是 falsy，会被当成「取不到」
退回 18，于是吸附判定提前 18px、回列表头少滚 18px、歌手页落位多空 18px。
统一走这一个读数：取不到才算 0，取到 0 就是 0 */
function tbhpPx(){
const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tbhp'));
return isFinite(v) ? v : 0;
}
function pinStickyY(){
const pin = document.getElementById('pin');
const pane = document.getElementById('pane');
if(!pin || !pane) return 0;
const tb = Math.round(tbhpPx());
const paneDoc = Math.round(pane.getBoundingClientRect().top + (window.pageYOffset || 0));
return Math.max(0, paneDoc - pin.offsetHeight - tb);
}
/* 整页滚动之后，「回到列表第一首」不再等于滚到页面 0（那样页头会重新翻出来）。
列表头就是固定区刚好吸住的位置；人已经在它上面就原地不动，绝不往下拽 */
function toListHome(behavior){
/* 刚点完「随机曲目」的那两秒里，落点由 scrollToNow 说了算：
过滤器校正之类的「回列表头」会把页从诗句落点拽到吸顶位，矮屏上尤其明显 */
if(window.__pickGuardUntil && Date.now() < window.__pickGuardUntil) return;
const st = pinStickyY(), now = window.pageYOffset || 0;
if(now > st + 1) scTo(st, behavior || 'auto');
}
function scTo(y, behavior){
const el = scEl(), top = Math.max(0, y || 0), bh = behavior || 'auto';
if(el) el.scrollTo({top: top, behavior: bh});
else window.scrollTo({top: top, behavior: bh});
}
/* ===== 歌单页整页滚动：把 #paneScroll 的滚动接口原样映射到 window =====
歌单页里列表不再自己滚（CSS 已放开），所有老代码里 ps.scrollTop / ps.scrollHeight
读写、ps.scrollTo()、量尺都还照旧调，只是落到了页面滚动上；
歌手页 / 专辑页的落位依赖面板内部那条轴，那边继续走原生内部滚动 */
const _NAT = {
st: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
sh: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
ch: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')
};
/* 三个页面都是整页滚动：滚动轴永远是 window，#paneScroll 只是被映射过去的一个别名。
歌手页 / 专辑页原来那条内部滚动轴已经撤掉，这里一律返回 true */
function docScroll(){ return true; }
(function(){
const el = document.getElementById('paneScroll');
if(!el || !_NAT.st) return;
const nativeTo = el.scrollTo;
Object.defineProperty(el, 'scrollTop', {
configurable: true,
get(){ return docScroll() ? (window.pageYOffset || 0) : _NAT.st.get.call(el); },
set(v){ if(docScroll()) window.scrollTo(0, v); else _NAT.st.set.call(el, v); }
});
Object.defineProperty(el, 'scrollHeight', {
configurable: true,
get(){
if(!docScroll()) return _NAT.sh.get.call(el);
return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
}
});
Object.defineProperty(el, 'clientHeight', {
configurable: true,
get(){ return docScroll() ? window.innerHeight : _NAT.ch.get.call(el); }
});
el.scrollTo = function(a, b){
/* 只传一个参数时（scrollTo({top,behavior})）必须原样透传：
写成 window.scrollTo(a, undefined) 会落进两参数重载，x 变成 NaN，页面直接跳回 0 */
if(docScroll()){
if(arguments.length > 1) window.scrollTo(a, b);
else window.scrollTo(a);
return;
}
return nativeTo.apply(el, arguments);
};
})();
/* ===== 歌单滑轨：自己画一条常驻亮条，滚动时整条点亮 ===== */
(function(){
var pane = document.getElementById('pane');
var pTop = document.getElementById('paneTop');
var sc = document.getElementById('paneScroll');
var bar = document.getElementById('paneBar');
if(!pane || !sc || !bar) return;
var thumb = bar.firstElementChild;
var cH = -1, cSh = -1, cTrack = -1, cTh = 30, hideT = 0;
function place(){
/* 滑轨方案1：轨道几何全部交给 CSS（顶端贴白线、底端压页脚），
这里不再写 top/height，只负责量尺和画点 */
measure();
pos();
}
/* 尺子只在这里量一次：滚动热路径上不再问 scrollHeight / offsetHeight，
那两个每次都要重排一遍，一帧问三次就是这一块发涩的根源 */
function measure(){
var h = sc.clientHeight, sh = sc.scrollHeight, track = bar.offsetHeight;
cH = h; cSh = sh; cTrack = track;
cTh = Math.min(track, Math.max(30, Math.round(h * h / Math.max(1, sh))));
thumb.style.height = cTh + 'px';
/* 内容不足一屏时整条不出现（用 class，别写内联 opacity） */
bar.classList.toggle('empty', sh <= h + 2);
}
function pos(){
if(!cTrack) return;
var max = cSh - cH;
var y = max > 0 ? (sc.scrollTop / max) * Math.max(0, cTrack - cTh) : 0;
lastY = y;
thumb.style.transform = 'translateY(' + y.toFixed(1) + 'px)';
}
var drag = null, lastY = 0;
function onRailScroll(){
pos();
bar.classList.add('live');
clearTimeout(hideT);
hideT = setTimeout(function(){ if(!drag) bar.classList.remove('live'); }, 800);
}
sc.addEventListener('scroll', onRailScroll, {passive:true});
/* 歌单页是整页滚，滚动事件落在 window 上 */
window.addEventListener('scroll', onRailScroll, {passive:true});
/* 拖动滑轨跳转：按住拖，或直接点轨道某处 */
function jumpTo(rel){
var track = cTrack || bar.offsetHeight, th = cTh;
var span = Math.max(1, track - th);
var max = Math.max(0, cSh - cH);
if(max <= 0) return;
sc.scrollTop = (Math.max(0, Math.min(span, rel)) / span) * max;
pos();
}
bar.addEventListener('pointerdown', function(e){
var track = cTrack || bar.offsetHeight;
if(!track || cSh <= cH + 2) return;
var rel = e.clientY - bar.getBoundingClientRect().top;
if(rel < lastY - 2 || rel > lastY + cTh + 2) jumpTo(rel - cTh / 2);
drag = {y: e.clientY, top: sc.scrollTop};
bar.classList.add('live', 'dragging');
try{ bar.setPointerCapture(e.pointerId); }catch(err){}
e.preventDefault();
}, {passive:false});
bar.addEventListener('pointermove', function(e){
if(!drag) return;
var track = cTrack || bar.offsetHeight, th = cTh;
var span = Math.max(1, track - th);
var max = Math.max(0, cSh - cH);
if(max <= 0) return;
/* 手感按「列表可视高度」归一：1px 拖动 = 列表高度的 1/cH。
这样以后轨道再改长短，拖起来的灵敏度都不会变 */
sc.scrollTop = drag.top + (e.clientY - drag.y) / Math.max(1, cH) * max;
e.preventDefault();
}, {passive:false});
function endDrag(e){
if(!drag) return;
drag = null;
bar.classList.remove('dragging');
try{ bar.releasePointerCapture(e.pointerId); }catch(err){}
clearTimeout(hideT);
hideT = setTimeout(function(){ bar.classList.remove('live'); }, 600);
}
bar.addEventListener('pointerup', endDrag);
bar.addEventListener('pointercancel', endDrag);
if(window.ResizeObserver){
try{ new ResizeObserver(place).observe(pTop || pane); }catch(e){}
}
window.addEventListener('resize', place);
if(window.visualViewport){ window.visualViewport.addEventListener('resize', place); }
/* 歌手页切换会改固定栏高度，外面可以叫它重量一次 */
window.__dadaBarSync = place;
setTimeout(place, 50);
setTimeout(place, 400);
})();
/* ===== 数据 ===== */
const RAW_SONGS = [
["Susan 说", "陶喆", "太平盛世", "https://p2.music.126.net/ZR6QuByWgej9-aRhZjLqHw==/109951163803188844.jpg", "R&B", "苦情"],
["普通女孩", "沙一汀EL", "敏感小孩", "https://p2.music.126.net/jzNlgKd59nIT-ZpomMvtqw==/109951174102598717.jpg", "说唱", "甜蜜"],
["所以你睡了没", "沙一汀EL", "所以你睡了没", "https://p2.music.126.net/aZeqFOP-Lz1eFudDwlKLkQ==/109951165001187104.jpg", "说唱", "深夜"],
["阳光下的星星", "金海心", "独立日", "https://p2.music.126.net/qx1f3oMS-vPSrfdvYZMl8A==/109951167193041941.jpg", "流行", "浪漫"],
["陪着你走", "Gibb-Z黄泽/ICE杨长青", "陪着你走", "https://p2.music.126.net/cmVWEmGXMv8iv8rxY_wYXw==/109951166520696945.jpg", "说唱", "甜蜜"],
["形容", "沈以诚", "初遇", "https://p2.music.126.net/1iLwRvMtUMYLZUNR-HQW7Q==/109951163957708692.jpg", "R&B", "浪漫"],
["坦白", "KnowKnow", "坦白", "https://p2.music.126.net/XQmLdnJAZ7WCQ12eginq1g==/109951166726666495.jpg", "说唱", "深夜"],
["慢慢喜欢你", "莫文蔚", "我们在中场相遇", "https://p2.music.126.net/VYZejIv5M-K4RsHKkyXQFQ==/109951165958895028.jpg", "流行", "甜蜜"],
["想你就写信", "杜宣达", "想你就写信", "https://p2.music.126.net/dXsbDRK0FxuRDcIdDP0yVg==/109951169507849968.jpg", "流行", "怀旧"],
["你的目光 (The Way You Felt)", "Alec Benjamin", "你的目光 (The Way You Felt)", "https://p2.music.126.net/2K92RP1Jrvixt4mG6IeEqw==/109951166068250739.jpg", "流行", "悲伤"],
["情感问题", "是的麦克雷", "情感问题", "https://p2.music.126.net/OgecAmrzpmrFDlj2k84pFQ==/109951169389573669.jpg", "流行", "怀旧"],
["请和这样的我恋爱吧", "王澳楠EVE", "请和这样的我恋爱吧", "https://p2.music.126.net/fLdM2ESSa4XoQkweg293Hg==/109951171000301499.jpg", "流行", "甜蜜"],
["医生", "UDG Records/Yoyi", "UDG FRESHMAN 2026 SHOW", "https://p2.music.126.net/yIco-8o-eq6P5CQ7ybIv-Q==/109951174087306724.jpg", "流行", "律动"],
["我们能不能不分手", "花儿乐队", "花季王朝", "https://p2.music.126.net/0Yoty7x0ZKLdUENAO5K2bA==/109951174028076153.jpg", "流行", "苦情"],
["大城小爱(Live)", "王力宏", "2006王力宏盖世英雄Live Concert演唱会全纪录", "https://p2.music.126.net/VO6eCEnJa-utaDQ-BO3DYg==/109951165958703234.jpg", "流行", "甜蜜"],
["心跳", "en（王翊恩）", "心跳", "https://p1.music.126.net/ULUkIqMdwCcWmVgveuS6Bg==/109951170676439855.jpg", "流行", "甜蜜"],
["再见", "张震岳", "再见", "https://p1.music.126.net/gqPj8m67CY6-HTFFjHuEvQ==/109951172439752652.jpg", "流行", "悲伤"],
["爱我别走", "张震岳", "秘密基地", "https://p1.music.126.net/v1W8Hwze0dr7wNmEas7gOw==/109951165621409161.jpg", "流行", "苦情"],
["路口", "张震岳", "OK", "https://p1.music.126.net/N61oLy0iLfEkZTHD2j87iA==/18693896697392706.jpg", "流行", "悲伤"],
["小宇", "张震岳", "OK", "https://p1.music.126.net/N61oLy0iLfEkZTHD2j87iA==/18693896697392706.jpg", "流行", "深夜"],
["思念是一种病", "张震岳/蔡健雅", "OK", "https://p1.music.126.net/N61oLy0iLfEkZTHD2j87iA==/18693896697392706.jpg", "流行", "悲伤"],
["才二十三", "方大同", "梦想家 The Dreamer", "https://p1.music.126.net/dlsDdLopwJrE8JlWgWbaOA==/109951170031584299.jpg", "R&B", "怀旧"],
["月亮代表谁的心", "陶喆", "黑色柳丁", "https://p1.music.126.net/FLIHPqpkfUBimQZB370agQ==/109951169237251638.jpg", "R&B", "深夜"],
["Angel", "陶喆", "黑色柳丁", "https://p1.music.126.net/FLIHPqpkfUBimQZB370agQ==/109951169237251638.jpg", "R&B", "浪漫"],
["寂寞的季节", "陶喆", "Ultrasound 乐之路 1997-2003", "https://p1.music.126.net/4uHOznBK63ZOa9vft8qjxQ==/109951164124485287.jpg", "R&B", "怀旧"],
["不如不见面", "梁淞Tsong/鬼鬼_非凡Gus", "不如不见面", "https://p1.music.126.net/yvxsmaZ4vmJbFuikK9suWQ==/109951163335310308.jpg", "流行", "悲伤"],
["迷途羔羊", "张震岳", "天兵", "https://p1.music.126.net/b1eSBbx2Yia0k89ocfOnjQ==/18677404023325159.jpg", "流行", "深夜"],
["阿姆斯特丹", "马思唯/KnowKnow/Higher Brothers", "黑马王子", "https://p1.music.126.net/G3CaguyN68IKKDrFuNeCQA==/109951170289918247.jpg", "说唱", "浪漫"],
["Coco Elva Tia", "马思唯/JZlee", "Humble Swag GT Mixtape", "https://p1.music.126.net/Z2qKcAdS0eAYrJuJMwa3VA==/109951167611690026.jpg", "说唱", "律动"],
["爱不单行", "火鸡", "爱不单行", "https://p1.music.126.net/WEkrM51oGxujMGAG5sqgnQ==/109951167178188769.jpg", "流行", "悲伤"],
["第57次取消发送", "菲菲公主（陆绮菲）", "第57次取消发送", "https://p1.music.126.net/urn8LGHXlT4XLnpliFBXLQ==/109951171482450403.jpg", "流行", "怀旧"],
["一万次悲伤", "逃跑计划", "世界", "https://p1.music.126.net/625-tE8OzdM-rWO37PgqlQ==/109951168111472442.jpg", "流行", "悲伤"],
["一直很安静", "呆呆破", "一直很安静", "https://p1.music.126.net/Jchy30dulCGauu_k4bdXsQ==/109951168551345038.jpg", "流行", "苦情"],
["雨爱", "杨丞琳", "雨爱", "https://p1.music.126.net/Qt6sfLxRCscFZVXhbQ4bfg==/109951172020385959.jpg", "流行", "悲伤"],
["珍珠", "NIAN424/Ty.", "珍珠", "https://p1.music.126.net/Tk8bKGFIt_5kcRXFpxyb_Q==/109951169277933957.jpg", "说唱", "律动"],
["从此以后", "虎皮蛋", "从此以后", "https://p1.music.126.net/_VvD_N-fYA_5hxdk5RaKkQ==/109951169034938313.jpg", "流行", "悲伤"],
["Leave Me Alone（寂寞作伴）", "TC", "Leave Me Alone", "https://p1.music.126.net/ut3ej8hjxACnIzanHch1AQ==/109951165562501951.jpg", "流行", "悲伤"],
["WMXGHZYSQN", "菲道尔", "WMXGHZYSQN", "https://p1.music.126.net/_oJBoanPa-FfyfAQ8tCpew==/109951168624189251.jpg", "流行", "悲伤"],
["新鸳鸯蝴蝶梦", "黄安", "新鸳鸯蝴蝶梦", "https://p1.music.126.net/0e_u62xdXx8lnb7OnmjWPw==/109951171968111173.jpg", "流行", "深夜"],
["我们俩", "郭顶", "微微", "https://p1.music.126.net/Zxb_k2LI77GLmXGg-k2r0g==/109951170514277229.jpg", "流行", "怀旧"],
["只你", "颜人中", "失眠症候群", "https://p1.music.126.net/8DkTnzi7jdjWGYl4qbwLCg==/109951164517295956.jpg", "流行", "深夜"],
["再次爱上你", "金润吉", "再次爱上你", "https://p1.music.126.net/CpFGqvJQILqbN44t6cfF3g==/109951167287280308.jpg", "流行", "悲伤"],
["COCO", "侃迪kandi", "胎记", "https://p1.music.126.net/Z1XuBDJ686NRPN0KWKT5Xw==/109951167354167069.jpg", "流行", "律动"],
["幻听", "许嵩", "梦游计", "https://p1.music.126.net/7X3irAHmXIkyZKu1OzDZdQ==/109951172321460834.jpg", "流行", "悲伤"],
["红豆", "方大同", "The Soulboy Collection", "https://p1.music.126.net/-UEqoOLy2P4dWzH3WrBlbA==/109951167164989067.jpg", "R&B", "浪漫"],
["拜托拜托", "王澳楠EVE", "拜托拜托", "https://p1.music.126.net/2Qu-0ZtzWG2t_o1Va_BgXA==/109951173543208755.jpg", "流行", "甜蜜"],
["Jessiya", "KUAN", "Bicameral Mind", "https://p1.music.126.net/YSxvZ3q5BO-FRMNHjvhB3g==/109951165789515867.jpg", "流行", "甜蜜"],
["甜甜圈", "kkluv", "DOUGHNUT", "https://p1.music.126.net/d8Yb2VofluIBBuhJEZ5XIg==/109951165992364719.jpg", "流行", "甜蜜"],
["南风", "CashTrippy", "南风", "https://p1.music.126.net/ecmXUDIi0jOhQBhA0UlFMg==/109951169054386080.jpg", "说唱", "苦情"],
["公路商店（issue）", "沧桑Cang333/Vital马睿骋", "公路商店（issue）", "https://p1.music.126.net/nB7xgcwA6dtVTNHy4FWN6A==/109951168957265004.jpg", "说唱", "怀旧"],
["情话", "余佳运", "情话", "https://p1.music.126.net/wq4kovh0U10fM6k7pkKA9w==/109951162978948565.jpg", "R&B", "甜蜜"],
["99%", "侯东Holdon", "1903室", "https://p1.music.126.net/4hWIkMPR0kNECzwd7DemCA==/109951169175583098.jpg", "流行", "甜蜜"],
["漩涡", "野生三十", "漩涡", "https://p1.music.126.net/hdwRg3_5OczZkZrueq0f9Q==/109951168149648292.jpg", "流行", "怀旧"],
["收藏", "呆呆破", "收藏", "https://p1.music.126.net/hRHo9O6Tnm5PrL1RgA82gg==/109951165483017231.jpg", "流行", "怀旧"],
["shut up", "bi8bo", "Do something", "https://p1.music.126.net/r5hFu38ada9EXZiBG4nsCw==/109951166644753834.jpg", "流行", "律动"],
["Lost ", "满舒克/Jony J", "Almost Perfect", "https://p1.music.126.net/5qz5CVIGDWLx7OXyp3rlwg==/109951173203263481.jpg", "说唱", "深夜"],
["巴陵戏", "Y.Z.H于哲浩/李晨曦Chrisulous", "巴陵戏", "https://p1.music.126.net/bt9gkgbA2EtZ86Q6rivsIw==/109951169854979775.jpg", "流行", "浪漫"],
["告白", "李大奔BENZO", "告白", "https://p1.music.126.net/6krpvhA5Hr4gBrhdqpbeNg==/109951168193404421.jpg", "说唱", "甜蜜"],
["戒断反应", "Kc", "戒断反应", "https://p1.music.126.net/PwNIbys00ULdY1YvKaMoew==/109951168736293192.jpg", "说唱", "苦情"],
["霓虹旅店", "Kc", "Popgun", "https://p1.music.126.net/Phz4XVSaJpdVBDaUJJWn-A==/109951165050228739.jpg", "说唱", "浪漫"],
["洗剪吹", "张方钊/罗福兴/水皮波/河北吴孟达", "洗剪吹", "https://p2.music.126.net/HDg_IDXu7VykjIu-8aWyQw==/109951168650495286.jpg", "说唱", "深夜"],
["霓虹甜心", "马赛克", "劲歌热舞", "https://p2.music.126.net/VR2KkMOrfrdoPGxSuOIrdw==/109951172218800146.jpg", "流行", "甜蜜"],
["那栋楼", "齐晨", "那栋楼", "https://p2.music.126.net/-lDjTchoDbDOFoM0H0zfCA==/7765850627089619.jpg", "流行", "甜蜜"],
["敏感 (LH x Z.TAO)", "鹿晗/黄子韬", "敏感 (LH x Z.TAO)", "https://p2.music.126.net/WmiOGxvOR35N1RRc2pGQBQ==/109951166673698512.jpg", "流行", "苦情"],
["想自由", "王安宇", "想自由", "https://p2.music.126.net/pV6YcSA_kYyEdj5qhgADig==/109951171127712388.jpg", "流行", "苦情"],
["几分之几", "en（王翊恩）", "几分之几", "https://p2.music.126.net/aWakJBGYe31HBiNVqjB3qA==/109951172478746495.jpg", "流行", "怀旧"],
["你不知道的事", "en（王翊恩）", "你不知道的事", "https://p2.music.126.net/wDfQkr4A2g9sD0odbIkCcw==/109951169061372126.jpg", "流行", "苦情"],
["情歌", "en（王翊恩）", "情歌", "https://p2.music.126.net/f20wCmcDgp1z9gVSfXl7fA==/109951169832306083.jpg", "流行", "怀旧"],
["同花顺", "en（王翊恩）", "同花顺", "https://p2.music.126.net/wJjq09hGqioawgnqmt2Hqw==/109951171853655954.jpg", "流行", "深夜"],
["HK NIGHT", "Lil Asian", "Million Chapter", "https://p2.music.126.net/C00xidcOhBYQyQMs-Uxa7w==/109951169215206645.jpg", "说唱", "深夜"],
["下雨天的每一晚", "江源东", "下雨天的每一晚", "https://p2.music.126.net/Yy2sOTJRPTSuZmYNaxWF8A==/109951163829489390.jpg", "流行", "甜蜜"],
["依赖", "安洛贤/MIKO", "依赖", "https://p2.music.126.net/vgWxWXFR6OImgONn765QRA==/109951171030022449.jpg", "流行", "甜蜜"],
["坏杀手", "探长", "坏杀手", "https://p2.music.126.net/6ZLf8dhmbkI0DlHNh9tgjw==/109951169712885581.jpg", "流行", "甜蜜"],
["猜", "二硕", "猜", "https://p1.music.126.net/G71kQg7E9SSxlt5SI54VLg==/109951171367039460.jpg", "流行", "苦情"],
["输情歌", "J. Sheon", "巷子内", "https://p1.music.126.net/MwZqD9QnBdp6qEhzQUHXXg==/109951164504726485.jpg", "流行", "悲伤"],
["Layla蕾拉", "张杰", "外南街1982", "https://p1.music.126.net/ohimiGI_BedL2nonsFOsKA==/109951168160227426.jpg", "流行", "悲伤"],
["NUNA", "队长", "NUNA", "https://p1.music.126.net/q9w-zHXuw4L-So6wa816lQ==/109951169168872749.jpg", "流行", "甜蜜"],
["半情歌", "step.jad依加", "半情歌", "https://p1.music.126.net/ROw9CASwYMvQvuDOH6eVbw==/109951171330027735.jpg", "R&B", "苦情"],
["赶路的蝴蝶", "step.jad依加/李佳隆", "赶路的蝴蝶", "https://p1.music.126.net/lgk28DVg7tR_1nzqcvYerA==/109951170261049870.jpg", "说唱", "苦情"],
["我要你别离开", "h3R3", "故事商铺·下", "https://p1.music.126.net/EAPZJZofC8YoFUReR1NPlw==/109951169794473161.jpg", "说唱", "苦情"],
["有，没有", "h3R3/丁肆Dicey", "有，没有", "https://p1.music.126.net/85ftXpVxHdT9tFiV3nzm-g==/109951170621739314.jpg", "说唱", "甜蜜"],
["南屏晚钟 (Remastered)", "蔡琴", "回到未来 国语老歌 (Remastered)", "https://p2.music.126.net/ywlEDcdWT6PE8RydPYfXlg==/109951163213084637.jpg", "流行", "深夜"],
["亲密爱人", "王若琳", "为爱做的一切", "https://p2.music.126.net/vpkPKxe6Ioe1hBM9GEs-iw==/109951165958788637.jpg", "R&B", "甜蜜"],
["R.", "李子豪(HtFR)/大喜", "R.", "https://p2.music.126.net/mir042BmDvrBeta0sDt0xQ==/109951163555488144.jpg", "流行", "苦情"],
["爱丫爱丫", "张国政", "爱丫爱丫", "https://p2.music.126.net/U6i3R7V-lzHEF_0DAn2Pfg==/109951167188570479.jpg", "流行", "甜蜜"],
["背对背 (feat. scarletchoir)", "User116/scarletchoir", "Baller Mixtape", "https://p2.music.126.net/Sk4LPLeA16M_RXR2J_SeIQ==/109951172587815473.jpg", "流行", "苦情"],
["H.", "李子豪(HtFR)", "H.", "https://p2.music.126.net/ck-kQ-fN6GuHMRpP-gwLyw==/109951164596370233.jpg", "流行", "悲伤"],
["第三人称", "hush！", "X", "https://p2.music.126.net/7JA4-uZnHgMmGm0DKIqfAQ==/109951168489584680.jpg", "流行", "悲伤"],
["0932", "陈小春", "绝对收藏", "https://p2.music.126.net/0wKSjHaHoSArmeNRVTcjKw==/755364488324199.jpg", "流行", "甜蜜"],
["思念病", "step.jad依加", "思念病", "https://p2.music.126.net/7mI5sIPv6F10FWpat_2u1w==/109951169366996756.jpg", "R&B", "悲伤"],
["从今以后", "Gen Neo", "从今以后", "https://p2.music.126.net/6RgxhdyqU1r0VxrsH_E9vQ==/109951163560511731.jpg", "R&B", "律动"],
["怪天气", "YELLOW黄宣/9m88", "怪天气", "https://p2.music.126.net/9ZlI8lDiDu1YioWqZSUj2w==/109951165307446422.jpg", "R&B", "律动"],
["小小虫", "方大同", "橙月", "https://p2.music.126.net/oOTHG5woHSA3qmUUhxCy1g==/109951168870419734.jpg", "R&B", "甜蜜"],
["年轮", "谟西Mercy", "异乡人", "https://p2.music.126.net/9yLmrRgyzqyUsmHUDcx6GA==/109951167830753022.jpg", "流行", "怀旧"],
["夜访吸血鬼", "谟西Mercy/P-Kid/邓典果DDG", "异乡人", "https://p2.music.126.net/9yLmrRgyzqyUsmHUDcx6GA==/109951167830753022.jpg", "说唱", "律动"],
["温热蝙蝠日记Acoustic", "柳戈", "温热蝙蝠日记", "https://p1.music.126.net/ee1jBR8ZCLISdvfj4jcy8Q==/109951164946651062.jpg", "流行", "浪漫"],
["他一定比我好", "Gordon Flanders", "他一定比我好", "https://p1.music.126.net/_H1dtl_fwaHTGAK8uLZz_g==/109951167091061248.jpg", "R&B", "怀旧"],
["抢先", "桃德李Todd Li", "抢先", "https://p1.music.126.net/aoxhrGqswLmyPDib4rckGQ==/109951165959603807.jpg", "R&B", "苦情"],
["太久", "刘思鉴/桃德李Todd Li", "太久？", "https://p1.music.126.net/BajHpJHBgaytfoOTtAQhaw==/109951163578331920.jpg", "R&B", "怀旧"],
["八都坊", "Cheeze/REDBOI", "八都坊", "https://p1.music.126.net/eMK1tcVci83-wwsWtlqzFw==/109951168020166204.jpg", "说唱", "律动"],
["小雨预告", "张洢豪", "Chill Beat·丘比特", "https://p1.music.126.net/teAkYMdL8pFx5CYd9ILuDA==/109951168171397579.jpg", "流行", "浪漫"],
["在你身边就失去超能力", "刘思鉴", "在你身边就失去超能力", "https://p1.music.126.net/wgbIfO1ikWNYPac8fSgw3g==/109951165007824405.jpg", "流行", "悲伤"],
["我知道（IKNOW）", "李学仕/Alvin艾尔文/Sapling/CashMoon/聚星未来", "我知道（IKNOW）", "https://p1.music.126.net/x-PIQmDU-tmFZTocF_VnwQ==/109951168449034416.jpg", "流行", "怀旧"],
["挚友", "周兴哲", "挚友", "https://p1.music.126.net/_QvycF0dxvVb7YNsl1nkPg==/109951168631133913.jpg", "R&B", "苦情"],
["你，好不好？", "周兴哲", "爱，教会我们的事", "https://p1.music.126.net/g-s49MkIbrY2tilBGHMqGg==/109951167056417996.jpg", "R&B", "悲伤"],
["怎么了", "周兴哲", "终于了解自由", "https://p1.music.126.net/VyGGk8QvpAVPjIzjrQcX8Q==/109951165958893769.jpg", "R&B", "悲伤"],
["飞船失事", "TizzyT", "飞船失事", "https://p1.music.126.net/RIoutexhj0ssRt625Agh_w==/109951167035823879.jpg", "说唱", "浪漫"],
["噩梦", "TizzyT", "Tizzy T", "https://p1.music.126.net/1l4Rf_t9Lw0PQvhRyNh11g==/109951172945880954.jpg", "说唱", "深夜"],
["冷战", "TizzyT/万妮达Vinida Weng", "做旧", "https://p1.music.126.net/YK-yJzfyYUWPhdm0HLMNrQ==/109951170726033538.jpg", "说唱", "深夜"],
["99", "TizzyT", "99", "https://p1.music.126.net/D-kiZM7mbHrqdB6X8Yoi8Q==/109951171947326885.jpg", "说唱", "甜蜜"],
["有种EMO版", "江辰", "D.emo", "https://p1.music.126.net/lo2W9vxLfy1NnjXAFkfSUg==/109951167125445766.jpg", "流行", "深夜"],
["Wanna be with you", "TizzyT/万妮达Vinida Weng", "夜行动物园", "https://p1.music.126.net/4TxzGe_8oCsklnIDrwmOsw==/109951172952572765.jpg", "说唱", "怀旧"],
["输入法打可爱按第五", "陈令韬", "输入法打可爱按第五", "https://p1.music.126.net/POlybyXKIRZUZIe1qJA_qA==/109951166500999291.jpg", "说唱", "深夜"],
["Say goodbye", "Nxmad诺曼德", "爱？", "https://p1.music.126.net/jX4yvXpyVHftJKMQHDLAJQ==/109951168639061291.jpg", "说唱", "苦情"],
["Tell Me You Love Me", "VEEZiE李魏西", "RNSOUL", "https://p1.music.126.net/41_iBji42TEDxBmhH8o5dQ==/109951169063121571.jpg", "流行", "甜蜜"],
["我听见雨的呼吸", "YKEY", "我听见雨的呼吸", "https://p2.music.126.net/NQL1IqcxFOVhHSyK1VQXEg==/109951167636435229.jpg", "说唱", "苦情"],
["Julie", "THOME", "Julie", "https://p2.music.126.net/g4zcGRbj1doGfYL5PGBXpw==/109951164860222833.jpg", "说唱", "甜蜜"],
["1 AM", "THOME", "CASANOVA", "https://p2.music.126.net/IuyhHbgZVnFHLjknh3JriQ==/109951168223326749.jpg", "说唱", "甜蜜"],
["If Only...", "ØZI", "If Only...", "https://p2.music.126.net/H_ecf65xUsfAFYde6GzTiw==/109951164200931958.jpg", "R&B", "苦情"],
["直到我", "青井", "直到我", "https://p2.music.126.net/ICTBsMBcifxvBFK5S7Rt_g==/109951166903464913.jpg", "流行", "悲伤"],
["trust me", "sunkis 宋秉勤", "trust me", "https://p2.music.126.net/LUSLfL0jlYMAjVPE1oPv1g==/109951165907388481.jpg", "R&B", "甜蜜"],
["抬头", "ZERONE/焦阿琳/康熙", "抬头", "https://p2.music.126.net/YIXKNUS2T2wZVOG-_od23g==/109951168160232345.jpg", "说唱", "悲伤"],
["真爱失踪庆典", "火鸡", "真爱失踪庆典", "https://p2.music.126.net/Ttznr8GyB2Bbi5i9NTYe3Q==/109951168706233429.jpg", "流行", "深夜"],
["和你的对话我不想排练", "buckit 陈楒潼", "和你的对话我不想排练", "https://p2.music.126.net/-xQoEAzxl-iGDbgi0t43MA==/109951166474631760.jpg", "流行", "甜蜜"],
["小城", "火鸡", "小城", "https://p2.music.126.net/vBl3450uQGLLfS5aFEPCqA==/109951168466766890.jpg", "流行", "深夜"],
["雨", "Matt吕彦良", "雨 (中国传统色·音乐专辑)", "https://p2.music.126.net/6dWt-mzx0IQV2Ksta0ri6Q==/109951168908112344.jpg", "R&B", "苦情"],
["夏夜晴朗的晚上", "Matt吕彦良", "Fresh Soul", "https://p2.music.126.net/FgpAVmwT8GwMSIbWff8dXA==/109951166353341462.jpg", "R&B", "浪漫"],
["飞", "Matt吕彦良", "飞", "https://p2.music.126.net/smZrWpMyIoE21rLnTTH3rw==/109951166129285745.jpg", "R&B", "苦情"],
["小心温差", "Matt吕彦良", "Fresh Soul", "https://p2.music.126.net/FgpAVmwT8GwMSIbWff8dXA==/109951166353341462.jpg", "R&B", "悲伤"],
["梨涡", "Milie", "梨涡", "https://p2.music.126.net/ZuOw9dNfU8nTu_aIao2Ruw==/109951166537786887.jpg", "流行", "悲伤"],
["没理由怪你", "赵珂", "没理由怪你", "https://p2.music.126.net/vYMnfg4wTG-fzl3Cf0tFYw==/109951166055825774.jpg", "流行", "苦情"],
["圈养玫瑰", "暴躁的兔子", "圈养玫瑰", "https://p2.music.126.net/AHlAOVEBpDu8gRCEaitCwQ==/109951168573638974.jpg", "流行", "浪漫"],
["Hey Baby Abr", "那奇沃夫", "Hey Baby Abr", "https://p2.music.126.net/XYGJX_7gp4NvP1Hnb2LOQQ==/109951166315074744.jpg", "说唱", "深夜"],
["结疤（Prod. JpBeatz)", "RICHNOMADIC", "DIRTY SNOW", "https://p2.music.126.net/7uDAyCcLQLzIg-kxi7S84w==/109951167325639000.jpg", "说唱", "律动"],
["飞飞", "功夫胖KUNGFU-PEN/KEY.L刘聪/THE-BETA", "飞飞", "https://p2.music.126.net/i3xST4Wuwu0HRgLlKBntDA==/109951169069857398.jpg", "说唱", "深夜"],
["LuvisDrug", "CashTrippy/KKECHO", "LuvisDrug", "https://p2.music.126.net/tnoRK9MF8eO0OOqNUg55rw==/109951167718902089.jpg", "说唱", "甜蜜"],
["遇见我算是你背时", "太帅了花/Copy/徐浩城", "摘月亮", "https://p2.music.126.net/b-rC_zFoypgqmFSS-LWECw==/109951165850294081.jpg", "流行", "甜蜜"],
["绫波丽", "Toryondacloud", "Toryondacloud Vol.2:Top Asian", "https://p2.music.126.net/-WOWHWVsxCVGE7jk29Wj4A==/109951170629591706.jpg", "说唱", "浪漫"],
["想转阴", "江皓南", "想转阴", "https://p2.music.126.net/ixOf0Mhe7_XJyH_8V5dyiQ==/109951168182594687.jpg", "流行", "怀旧"],
["不亏不欠", "Aaron Young", "不亏不欠", "https://p2.music.126.net/cxdwy7Rtt8BgCqTP56p8iQ==/109951166051419253.jpg", "流行", "苦情"],
["草原上的姑娘", "曲甲/YOUNG13DBABY", "粉红男孩拯救世界", "https://p2.music.126.net/tACDcZB7xdkZ0ba0Ka69Vw==/109951165671526901.jpg", "说唱", "甜蜜"],
["格桑花", "曲甲/wweimm微米", "格桑花", "https://p2.music.126.net/SwWq9zJEmTAcQs7KyZTRpA==/109951165139534093.jpg", "说唱", "苦情"],
["Without U", "曲甲", "粉红男孩拯救世界", "https://p1.music.126.net/tACDcZB7xdkZ0ba0Ka69Vw==/109951165671526901.jpg", "说唱", "甜蜜"],
["for ya（男声版）", "曲甲", "for ya（男声版）", "https://p1.music.126.net/puqKoA5GLVWHNNqZGRsLeg==/109951165792322647.jpg", "说唱", "甜蜜"],
["加了你的微信你不理我", "曲甲", "加了你的微信你不理我", "https://p1.music.126.net/HnLVM6zI3z8lanOiBjPFZw==/109951165889927964.jpg", "说唱", "律动"],
["给时间一点时间", "曲甲", "给时间一点时间", "https://p1.music.126.net/QubyhrwG_z1AdNfTldFQRA==/109951165744983828.jpg", "说唱", "深夜"],
["珍宝", "Dobi", "珍宝", "https://p1.music.126.net/pK64h8Oq87Hn08gqRUwMzQ==/109951168009199820.jpg", "说唱", "怀旧"],
["无人提起", "制造热搜/果妹/Dobi", "无人提起", "https://p1.music.126.net/RPgBLmbc4i9YVPknPFyOYw==/109951165480628423.jpg", "说唱", "悲伤"],
["雨靴", "Dobi", "雨靴", "https://p1.music.126.net/AbpAuJIi3hsdIb9K64fuMQ==/109951164143661688.jpg", "说唱", "悲伤"],
["我宝贝", "Dobi", "我宝贝", "https://p1.music.126.net/JIAt_aLcAeSTmxth1ErOkQ==/109951165421156702.jpg", "说唱", "甜蜜"],
["炊烟", "队长/Dobi", "炊烟", "https://p1.music.126.net/fpPgy5r0hdHLMFUvQbNoqg==/109951169790225038.jpg", "说唱", "苦情"],
["桃花劫", "SSr/Dobi/饺子/ljz329", "桃花劫", "https://p1.music.126.net/p1hvZFmbqO2Ud7WWcHEPvA==/109951167355468163.jpg", "说唱", "怀旧"],
["Truthfully", "A1 TRIP/Dobi", "Truthfully", "https://p1.music.126.net/6DMdP7nJYiDzMbxyZfsYEA==/109951167397220658.jpg", "说唱", "苦情"],
["算主角", "陈柯霓（CHENge）/Dobi", "算主角", "https://p1.music.126.net/6xlcUGOVW0ABamkGTGAJcA==/109951168571522401.jpg", "说唱", "悲伤"],
["今晚的星星也很亮", "Lucdm/Ulena", "今晚的星星也很亮", "https://p1.music.126.net/3b1TeJXmD9lr9SNDMUN5ig==/109951165526934569.jpg", "说唱", "甜蜜"],
["那一种", "Lukie.Y", "那一种", "https://p1.music.126.net/Yjik6vVc2I0tJdzk9ZFdnQ==/109951168306728092.jpg", "流行", "怀旧"],
["竹篮打水", "Lukie.Y", "那一种", "https://p1.music.126.net/Yjik6vVc2I0tJdzk9ZFdnQ==/109951168306728092.jpg", "流行", "悲伤"],
["说好的爱呢", "杜宣达", "说好的爱呢", "https://p1.music.126.net/Gba5HEK7PC7xHA1vwlFtCw==/109951168602395135.jpg", "流行", "悲伤"],
["受罪（So sick）", "杨继森7up", "SevenEmotionOnline", "https://p2.music.126.net/47VKPfJuggcokYSdqDfpxg==/109951168429179514.jpg", "流行", "悲伤"],
["藏式情歌", "才昂仁增", "藏式情歌", "https://p2.music.126.net/FgfWQiB1wcqsuFkHGSMq4A==/109951168743029378.jpg", "流行", "悲伤"],
["侠盗猎爱手", "Oliver Jiang/NoLabelCrew", "侠盗猎爱手", "https://p2.music.126.net/6m1L6KQQ2PXbmcm_w0yqnw==/109951167342628442.jpg", "流行", "甜蜜"],
["小韫", "Steven", "小韫", "https://p2.music.126.net/abenTyeYd16B98VO3McM3A==/109951168719777500.jpg", "流行", "苦情"],
["末日", "王子明", "王子", "https://p2.music.126.net/BO7XAJLSQIczIEL97_7Jgg==/109951168944119522.jpg", "流行", "悲伤"],
["Waiting for Love", "黄恺", "十七八九", "https://p2.music.126.net/CI4VRhga-6Wm7xvFpJguPg==/109951165706508059.jpg", "流行", "甜蜜"],
["中间人", "Ice Paper", "中间人", "https://p2.music.126.net/VxjFHwt1cyJ-BMGf9jQ9Lw==/109951167894828101.jpg", "说唱", "苦情"],
["楼顶", "Ice Paper/Lil Howcy", "楼顶", "https://p2.music.126.net/KSyATi12QHvsHXtGrXYnhQ==/109951168602339985.jpg", "说唱", "深夜"],
["漂流", "NaCho", "漂流", "https://p2.music.126.net/yS94UfjrHkv3VYaKSkCVzw==/109951168862224013.jpg", "流行", "悲伤"],
["颜如玉", "李大奔BENZO", "IDOL", "https://p2.music.126.net/OEpGbug0mUmvZ98OyPihcA==/109951172952607296.jpg", "说唱", "律动"],
["夏日桑格利亚", "Yaoanzhu/Taisheng Music", "夏日桑格利亚", "https://p2.music.126.net/mi83IRcgyHZbmy3ykXZW0g==/109951168794808229.jpg", "说唱", "浪漫"],
["不在乎", "YKEY", "不在乎", "https://p2.music.126.net/bsi28MXwrG6T2MTyY5FJfg==/109951168507187252.jpg", "说唱", "悲伤"],
["你不应该离开我（不插电版）", "YKEY", "你不应该离开我", "https://p2.music.126.net/0aEPGNBjpecJd4VtzjC0kA==/109951164714652077.jpg", "说唱", "苦情"],
["怎么会", "YKEY", "怎么会", "https://p2.music.126.net/RWcVPyMmwz-0R9uNrPo9JQ==/109951168675543929.jpg", "说唱", "苦情"],
["00:01", "YKEY", "我们来自不同地方：巴蜀之地", "https://p2.music.126.net/fhXUqbcgqbCwyAnty3FZ1w==/109951169913963633.jpg", "说唱", "浪漫"],
["抑郁", "YKEY", "抑郁", "https://p2.music.126.net/9ytKsmcrMgwZEYCRy2j4aQ==/109951166387459685.jpg", "说唱", "悲伤"],
["万古药", "CashTrippy", "万古药", "https://p2.music.126.net/W8fJpqEejjLsBnAHV1IbJA==/109951168879481115.jpg", "说唱", "怀旧"],
["喜头悲尾", "niney/恒星", "喜头悲尾", "https://p2.music.126.net/27kzT7k95svEPbHp_hCDjg==/109951168842646889.jpg", "流行", "怀旧"],
["奢侈品", "BOBBYNOPEACE", "王国之泪", "https://p2.music.126.net/vv8_loMJ5ZFGGh55xxcpdA==/109951169155146776.jpg", "说唱", "悲伤"],
["泪桥", "火鸡", "泪桥", "https://p2.music.126.net/PD6q0C_VHwIbdJ9dcKt-lg==/109951169046039250.jpg", "流行", "悲伤"],
["乐透 Lötto", "yilun!", "Post Child", "https://p2.music.126.net/hFoDphs1z1SbspUn7uYbQg==/109951168673264321.jpg", "流行", "苦情"],
["我的阁楼", "Brian Cheng", "我的阁楼", "https://p2.music.126.net/DNB6mMgA_mOn8gcTwZn7JQ==/109951169033944939.jpg", "流行", "甜蜜"],
["無视 Ft.JinJiBeWater隼", "BOBBYNOPEACE/JinJiBeWater_隼", "王国之泪", "https://p2.music.126.net/vv8_loMJ5ZFGGh55xxcpdA==/109951169155146776.jpg", "说唱", "律动"],
["不想听你哭", "荨麻疹", "美好的世界", "https://p2.music.126.net/EAfhP3TvdpgIuCJnEntHuA==/109951169114219430.jpg", "流行", "悲伤"],
["3000", "Mosedontbesilly/Top Barry/INDEcompany", "3000", "https://p1.music.126.net/ue7DfwRPtm78zg-RS4mS7w==/109951169208573287.jpg", "说唱", "苦情"],
["温热蝙蝠日记（钢琴版）", "柳戈", "温热蝙蝠日记", "https://p1.music.126.net/ee1jBR8ZCLISdvfj4jcy8Q==/109951164946651062.jpg", "流行", "浪漫"],
["刀子嘴豆腐心", "ZERONE/Top Barry", "Modern luv", "https://p1.music.126.net/KRPtit4DXP6ymhwDR9oqTw==/109951169219706191.jpg", "说唱", "苦情"],
["___(Prod.AIRAVATA)", "SASIOVERLXRD", "SAMURDER", "https://p1.music.126.net/7n4gZTBCNu_pm4SzYZXd5Q==/109951168550319106.jpg", "说唱", "悲伤"],
["人马(Prod.TrezBOIGrout)", "SASIOVERLXRD", "纳萨力克", "https://p1.music.126.net/JxibpM2HRpFEoRF6L_XEeg==/109951168569985385.jpg", "说唱", "律动"],
["玛奇玛 (Prod.muto)", "SASIOVERLXRD", "成嶋亮", "https://p1.music.126.net/cabX9QFRIZa2dHJny-qTpg==/109951167009569183.jpg", "说唱", "苦情"],
["偷心", "SASIOVERLXRD/连麻Swimming", "偷心", "https://p1.music.126.net/QGz52525n-ZEqf9LENbZig==/109951163256839164.jpg", "说唱", "悲伤"],
["真心话就是大冒险 (Ft.河北Ye)", "张方钊/河北吴孟达", "答应我会幸福", "https://p1.music.126.net/oX5o-Jww_qAj2IjnCi_aSQ==/109951173999073878.jpg", "说唱", "悲伤"],
["真心话就是大冒险", "张方钊", "真心话就是大冒险", "https://p1.music.126.net/HGSaT2_1czL-RRMmX8LdgQ==/109951166868359029.jpg", "说唱", "怀旧"],
["我像一个傻瓜（Frowned blueface）", "河北吴孟达/张方钊", "我像一个傻瓜（Frowned blueface）", "https://p1.music.126.net/IrfwEZk4t7VkSBz2pjfb3w==/109951164406810741.jpg", "说唱", "苦情"],
["龙卷风", "张方钊/河北吴孟达/WASTED CLUB", "大牌走在东里路", "https://p1.music.126.net/LFPTExq-CBoIKpNcn6dlGw==/109951174017872696.jpg", "说唱", "悲伤"],
["计划里", "王子明/WYAN王毓千", "计划里", "https://p1.music.126.net/68xIGjoPfafgKwjz7kA5gA==/109951169199558356.jpg", "流行", "苦情"],
["如果我们当时一起会怎么样", "丁世光", "神经志", "https://p1.music.126.net/vHgX5LPws_TSNzjeTGt_sQ==/109951163087231653.jpg", "R&B", "怀旧"],
["月食(The Weeping Woman)", "丁世光", "月食(The Weeping Woman)", "https://p1.music.126.net/RisAb_CHMuLJFaSZfzysow==/109951163745879553.jpg", "R&B", "苦情"],
["瘦子", "丁世光", "瘦子", "https://p1.music.126.net/YbHNtaeJXs2F5palNFyLvg==/109951169389487541.jpg", "R&B", "甜蜜"],
["天台爱", "Yaoanzhu/GNO", "天台爱", "https://p1.music.126.net/XrfnE1vsipMO_053h1__5w==/109951167893445624.jpg", "说唱", "甜蜜"],
["仲夏之夜你从星空奔向我的眼睛（Prod.Pink)", "Yaoanzhu/Ranhot", "仲夏之夜", "https://p1.music.126.net/FaAEw2_cq5IKOhTZD2y9cQ==/109951165034707754.jpg", "说唱", "浪漫"],
["忧乐美 (Feat.JinJiBeWater隼)", "Yaoanzhu/JinJiBeWater_隼", "忧乐美", "https://p1.music.126.net/8CvOuA2IlxRl7t1mznoQ7A==/109951166786378873.jpg", "说唱", "苦情"],
["Hola señorita (Prod.by SH)", "Yaoanzhu/xxxmiracle", "Hola señorita", "https://p2.music.126.net/-YnP3EosKtpcRruuVzgcuQ==/109951167530778701.jpg", "说唱", "律动"],
["养猪", "Yaoanzhu", "养猪の王", "https://p2.music.126.net/cT99lt7VwWxcYFbXRHZPLQ==/109951165546409132.jpg", "说唱", "浪漫"],
["雪梨花开", "A1 TRIP/Kevin罗凯文/Yaoanzhu", "雪梨花开", "https://p2.music.126.net/rS657OnD7ZAMnp4kyTr89g==/109951169351797713.jpg", "说唱", "深夜"],
["小地方大梦想 (Live)", "罗言/JinJiBeWater_隼", "新说唱2024 第五期 (上)", "https://p2.music.126.net/vPJFv5fM1u8SuSPhIeiwgw==/109951169643740435.jpg", "说唱", "深夜"],
["如果我只是张焱 谁会爱我真切", "三火flame", "白石桥南", "https://p2.music.126.net/edPijUmVh8bphwTgd44SiA==/109951169019182276.jpg", "说唱", "悲伤"],
["白桃花", "三火flame", "白石桥南", "https://p2.music.126.net/edPijUmVh8bphwTgd44SiA==/109951169019182276.jpg", "说唱", "苦情"],
["海蚀崖", "沧桑Cang333", "奇幻漂流", "https://p2.music.126.net/e5n9ii600cfMXfROClvh8w==/109951169635625361.jpg", "说唱", "甜蜜"],
["晚自修后", "沧桑Cang333/Kevin罗凯文", "晚自修后", "https://p2.music.126.net/LEpfXSunZV_jbgtAaQ7j3g==/109951168904721526.jpg", "说唱", "怀旧"],
["被你骗 和你吻", "三火flame/沧桑Cang333", "白石桥南", "https://p2.music.126.net/edPijUmVh8bphwTgd44SiA==/109951169019182276.jpg", "说唱", "苦情"],
["别再找我的麻烦", "YKEY/梁硕 SHEK", "别再找我的麻烦", "https://p2.music.126.net/yqbgwDzaOdRuZj1d7fvLbA==/109951168634331143.jpg", "说唱", "怀旧"],
["Be alone", "姚御正Zed", "Be alone", "https://p2.music.126.net/emHiW57hQPWzIA1q7dNvzg==/109951167917736947.jpg", "流行", "悲伤"],
["最近 也不是最近", "沧桑Cang333/三火flame", "奇幻漂流", "https://p2.music.126.net/e5n9ii600cfMXfROClvh8w==/109951169635625361.jpg", "说唱", "悲伤"],
["Marry", "Top Barry/INDEcompany", "How I Shine", "https://p2.music.126.net/XQgLpatV-LFMdx55WuV8bA==/109951169706853419.jpg", "说唱", "苦情"],
["为什么还不来", "BlackC", "0223", "https://p2.music.126.net/WuTjg26EwsmqXUn84KVTsA==/109951167395692786.jpg", "说唱", "苦情"],
["爱你但说不出口", "Karencici", "爱你但说不出口", "https://p2.music.126.net/7dcmx3ozMurpU1g49xvHxg==/109951169800563507.jpg", "R&B", "甜蜜"],
["玫瑰的花季", "胥睿", "玫瑰的花季", "https://p2.music.126.net/cqtfWQXKZv4ShSzu4ap0ig==/109951170728237416.jpg", "流行", "浪漫"],
["面具ARIA", "1CEKary艾斯凯瑞/Tlatre特雷西", "面具ARIA", "https://p2.music.126.net/N9bwi3lmw_QMmGiCcdAgzA==/109951170131264225.jpg", "说唱", "浪漫"],
["处处遗憾", "颜人中", "处处遗憾", "https://p2.music.126.net/w7kvcbVSv5WjsVuLeCQFyg==/109951172634863266.jpg", "流行", "苦情"],
["有可能的夜晚", "颜人中", "有可能的夜晚", "https://p2.music.126.net/gIem1coXkK8QGlQPjqNvbQ==/109951163849728760.jpg", "流行", "浪漫"],
["很需要", "颜人中", "很需要", "https://p2.music.126.net/MsfKPs-s39Wf0891wpR_Eg==/109951164418238873.jpg", "流行", "甜蜜"],
["孤单心事", "颜人中", "孤单心事", "https://p2.music.126.net/0KCMOKHHbimwfdVvPPBpTA==/109951164034526943.jpg", "流行", "甜蜜"],
["下一个天亮", "颜人中", "月光、背影与海", "https://p2.music.126.net/tnptLhv4Ni0rCcJKHuH99w==/109951168073189447.jpg", "流行", "浪漫"],
["某年某月某天", "颜人中", "某年某月某天", "https://p2.music.126.net/CTFzb4yty-5hlCFTWX-Ybw==/109951165054989345.jpg", "流行", "苦情"],
["My love", "颜人中", "感情事故", "https://p2.music.126.net/Ym3N-yC83r8l0Sf6ht5qIA==/109951165454950112.jpg", "流行", "甜蜜"],
["祝你爱我到天荒地老", "颜人中/VaVa毛衍七", "祝你爱我到天荒地老", "https://p2.music.126.net/HUndbFyGT5_Eiei0pbiK-w==/109951164124732670.jpg", "说唱", "甜蜜"],
["你想要的", "颜人中", "你想要的", "https://p1.music.126.net/OzDIi7gUmsPkRUtF-slgYA==/109951164844070975.jpg", "流行", "苦情"],
["夏夜最后的烟火", "颜人中", "夏夜最后的烟火", "https://p1.music.126.net/i1p1CCz6PaDF2Gs0RqKJBQ==/109951165349625690.jpg", "流行", "浪漫"],
["有些", "颜人中", "失眠症候群", "https://p1.music.126.net/8DkTnzi7jdjWGYl4qbwLCg==/109951164517295956.jpg", "流行", "悲伤"],
["我只能离开", "颜人中", "初恋那件小事 电视剧原声带", "https://p1.music.126.net/5GPFbTQU-kW57PGv_7LeBw==/109951164440649436.jpg", "流行", "悲伤"],
["晚安", "颜人中", "晚安", "https://p1.music.126.net/-rC55JsnmEWvafJQsAZaWw==/109951170473693123.jpg", "流行", "苦情"],
["嗜好", "颜人中", "嗜好", "https://p1.music.126.net/J6HaJjtgv-yVVjyUm-h-AA==/109951164373633387.jpg", "流行", "怀旧"],
["刻在心底的你", "虎皮蛋", "刻在心底的你", "https://p1.music.126.net/M3IsCgHVRd3RVUIpNLhMpQ==/109951169511402042.jpg", "流行", "苦情"],
["淤泥pt.2", "虎皮蛋", "'18'The album", "https://p1.music.126.net/DnCGSeJYxU7eJUqWYKZ7Jg==/109951168870478214.jpg", "流行", "苦情"],
["PUA", "虎皮蛋/沧桑Cang333/Starling8", "PUA", "https://p1.music.126.net/R8xYwZZZLbfl4AJAjh442Q==/109951168213698630.jpg", "说唱", "苦情"],
["轻描淡写", "虎皮蛋/Choco/DRODUMANA", "轻描淡写", "https://p1.music.126.net/aS6i78ckEhxNEKnyhroZ3Q==/109951168071140396.jpg", "说唱", "浪漫"],
["细嚼慢咽", "虎皮蛋/曲甲/沧桑Cang333", "细嚼慢咽", "https://p1.music.126.net/1LIozBqhzVuVQHjfctTCSw==/109951168437800119.jpg", "说唱", "深夜"],
["唯一", "有三/TizzyT", "三生有幸", "https://p1.music.126.net/V7xpa_KO46FtClqT0XZ5xQ==/109951169976629191.jpg", "说唱", "甜蜜"],
["沦陷", "贾格JuggShots", "沦陷", "https://p2.music.126.net/ctib5R--oR68W2IrOk765w==/109951169635716223.jpg", "流行", "甜蜜"],
["胆小鬼（Shy Girl）", "KEST", "树洞音乐会", "https://p2.music.126.net/Ne5LWSNuirnvGyaYHzDRYQ==/109951167801147936.jpg", "说唱", "怀旧"],
["不断Part2（h3R3 remix）", "h3R3", "不断Part2（h3R3 Remix）", "https://p2.music.126.net/DFtYeo4x_Jq8XyBRDIItbw==/109951164739724566.jpg", "说唱", "悲伤"],
["发火", "余佳运", "余佳运 SINCE 1994", "https://p2.music.126.net/lQquBDnd1jVXU1W4lRVDQg==/109951164333148921.jpg", "R&B", "浪漫"],
["圣尼古拉斯的雪天", "刘思鉴", "圣尼古拉斯的雪天", "https://p2.music.126.net/WfXBQ4v8cLAxN722UvDUIw==/109951165560718212.jpg", "流行", "深夜"],
["梦话", "王子为", "Feel My Soul", "https://p2.music.126.net/fz8fbFTEdLS7zJdmgyNt2g==/109951165761524431.jpg", "流行", "深夜"],
["草履虫", "大D(DLyn)", "草履虫", "https://p2.music.126.net/YiJTaEjTjg4vkKPhlIb3mw==/109951169589064437.jpg", "流行", "怀旧"],
["三心二意", "刘思鉴", "三心二意", "https://p2.music.126.net/C7dtowdIQavZaoKyno6L6g==/109951170633023696.jpg", "流行", "苦情"],
["我的爱没前奏", "罗森涛", "我的爱没前奏", "https://p2.music.126.net/PpG2IefC0Ekb9F6XyDRdiA==/109951170513657128.jpg", "流行", "甜蜜"],
["值得", "温政贤", "值得", "https://p2.music.126.net/L6_zSFcB4M3P0yeVeHONeg==/109951168780490549.jpg", "流行", "甜蜜"],
["曈", "刘思鉴", "曈", "https://p2.music.126.net/hr4NbGee7965twiGWEG7kQ==/109951170731776146.jpg", "流行", "怀旧"],
["龙卷风摧毁停车场", "刘思鉴", "振作！！！！！", "https://p2.music.126.net/-CPNrXKZhQXjcJ93wt7ARw==/109951170379470042.jpg", "流行", "苦情"],
["死疙瘩Pt.2", "绵阳STAR/康熙", "死疙瘩Pt.2", "https://p2.music.126.net/44WbfhKyUjBcJLPDCtRTww==/109951170501560381.jpg", "说唱", "悲伤"],
["你幸福了那我呢", "绵阳STAR/柴行敏", "你幸福了那我呢", "https://p2.music.126.net/WDLW4lW3WnrXSpWQKwlH4w==/109951170015003051.jpg", "说唱", "苦情"],
["小小宇", "那奇沃夫/yihuik苡慧", "小小宇", "https://p2.music.126.net/-RV1QVBxDhCDkxPN4NhfQQ==/109951168862349541.jpg", "说唱", "浪漫"],
["雨季秘密", "Show K", "雨季秘密", "https://p2.music.126.net/mgVbsO34iNk0t-_vS1pgsg==/109951169608277586.jpg", "说唱", "浪漫"],
["无一幸免", "高旭", "无一幸免", "https://p2.music.126.net/CMReCVVoThXt-i2IaU-BXQ==/109951169717755408.jpg", "流行", "苦情"],
["冻结的诺言", "高旭", "灵魂破碎综合征", "https://p2.music.126.net/CWC0fYyEpEXHUK91vUtyFQ==/109951171424793838.jpg", "流行", "悲伤"],
["普鲁斯特效应", "高旭", "普鲁斯特效应", "https://p2.music.126.net/b7b21FNmnBUSIXNQxPeOVA==/109951168160477233.jpg", "流行", "怀旧"],
["不做你的朋友", "高旭", "不做你的朋友", "https://p2.music.126.net/rgIg7Rq001mvRS29kA3pXw==/109951165458818666.jpg", "流行", "苦情"],
["公主偏头痛", "王子明", "王子", "https://p2.music.126.net/BO7XAJLSQIczIEL97_7Jgg==/109951168944119522.jpg", "流行", "甜蜜"],
["清醒梦", "高旭/AnsrJ", "清醒梦", "https://p2.music.126.net/pVEO0E7_sDjibYs6cR91zg==/109951168892957672.jpg", "流行", "深夜"],
["慢冷", "WiFi歪歪/Mikey-18", "慢冷", "https://p2.music.126.net/wh3Qy8jeHRjBIVD839NeAw==/109951169201962809.jpg", "流行", "浪漫"],
["你抱着我掉眼泪", "极品贵公子/1CEKary艾斯凯瑞", "你抱着我掉眼泪", "https://p2.music.126.net/fQXCtFBnVw0Vqx9QBA52-w==/109951169789599291.jpg", "说唱", "悲伤"],
["迷失的黑夜", "吴炳文/sea蕊", "迷失的黑夜", "https://p2.music.126.net/lO3tdKqTPSJHeOHjwBab0g==/109951172443542831.jpg", "流行", "怀旧"],
["失约海2.0", "h3R3/吴炳文", "失约海2.0", "https://p2.music.126.net/WRQE8y-A881NobVosYeTgw==/109951169886211525.jpg", "说唱", "怀旧"],
["独行侠+爱如潮水（remix）", "sea蕊/吴炳文", "独行侠+爱如潮水（Remix）", "https://p2.music.126.net/ra554YmMoOBw8_8xDiDZNg==/109951166276735546.jpg", "说唱", "深夜"],
["心动", "吴炳文", "心动", "https://p2.music.126.net/i_7W2IKWx8eyR46RzdeXAw==/109951167926339932.jpg", "流行", "甜蜜"],
["夜色滚烫", "叶明净", "夜色滚烫", "https://p2.music.126.net/HEyJtOjAARLLA6lI2ESlIA==/109951174221685726.jpg", "流行", "深夜"],
["雨下一整夜", "ICE杨长青", "雨下一整夜", "https://p2.music.126.net/TRr91heuPIUrOIpT7zsYdg==/109951169731687290.jpg", "说唱", "悲伤"],
["都市霓虹", "SFNT/TizzyT/有三/HEAT J/Crazy C", "都市霓虹", "https://p2.music.126.net/zOHodXE72Ua2HoVNUevS2A==/109951168977661530.jpg", "说唱", "浪漫"],
["天亮就要走", "THE-BETA/功夫胖KUNGFU-PEN/陈一豪Clear/Kimmick/INDEcompany", "蒙特卡洛在哪", "https://p2.music.126.net/mV0j-GNCPPpUYjMJj2npOA==/109951170035152173.jpg", "说唱", "怀旧"],
["千禧年圣诞最后一夜", "Vansdaddy", "牛窝坑秋冬随笔2024", "https://p2.music.126.net/tPR1t9VPOSUZY5opMrFR9A==/109951170280947462.jpg", "流行", "怀旧"],
["暴雨", "董唧唧", "暴雨", "https://p2.music.126.net/A-xVrsw4bTxfyQWGhEyZVA==/109951168002290838.jpg", "流行", "苦情"],
["人为财死 鸟为食亡", "mac ova seas", "Born 2 Be", "https://p2.music.126.net/6MR8pawUv3JLVLV_kJ8FEQ==/109951164917272861.jpg", "说唱", "律动"],
["丘比特", "mac ova seas", "丘比特", "https://p2.music.126.net/iM3hmXXeiYv9pbyh6AKl8w==/109951167080850116.jpg", "说唱", "甜蜜"],
["My Back", "mac ova seas", "My Back", "https://p2.music.126.net/z5hEwkgBs1bbSikNHaircw==/109951164571698372.jpg", "说唱", "甜蜜"],
["LET ME LUV U", "mac ova seas/付思遥", "MOSLOS", "https://p2.music.126.net/nmOWPii-tnHeLzMjhbqaxA==/109951168945233919.jpg", "说唱", "苦情"],
["华语流行金曲2024", "Vansdaddy/黄格雷", "华语流行金曲2024", "https://p1.music.126.net/xAjp85Ag-jSknxUuZKHKLg==/109951170201062473.jpg", "流行", "苦情"],
["讴歌", "Vansdaddy", "讴歌", "https://p1.music.126.net/xfPdDoM-Kk14BFdJT7Qxgw==/109951169164991342.jpg", "流行", "悲伤"],
["我最喜欢冷天气", "DeeZoo", "我最喜欢冷天气", "https://p1.music.126.net/AzqsOYfsioTV93QTN_AKMA==/109951169303287093.jpg", "说唱", "悲伤"],
["文城", "Vansdaddy/mac ova seas", "牛窝坑之子", "https://p1.music.126.net/YBZo2_Q0lfEBT3VpAFUifA==/109951169660676418.jpg", "说唱", "苦情"],
["寂寞寂寞不好", "曹格", "寂寞寂寞不好", "https://p1.music.126.net/kHq7K_Nv0-GkaW4ITg0gMA==/109951163967345354.jpg", "流行", "甜蜜"],
["Puerto Rico", "ZAVIS", "Songs 4 Ladies", "https://p1.music.126.net/cfqrZGvvru1r6zbiNl15Wg==/109951171500847724.jpg", "流行", "律动"],
["Forget it （feat. Mac Ova Seas）", "SETI/mac ova seas", "nightfall EP", "https://p1.music.126.net/_jRndEytHJkJbSkoOUQ49g==/109951169859352741.jpg", "说唱", "深夜"],
["昨夜风今宵月", "庄淇玟(29#)", "昨夜风今宵月", "https://p1.music.126.net/ngsDeE9JviRUloNbS7x-WA==/109951171392010406.jpg", "流行", "浪漫"],
["杨过", "Vinz-T", "杨过", "https://p1.music.126.net/ChL9YWc5fTy4vWQymYaq5Q==/109951171367306368.jpg", "说唱", "律动"],
["Know My Name", "Vinz-T/MacDiego迪椰果", "Know My Name", "https://p1.music.126.net/LxLwJaA9hNOd_4n29bw9fw==/109951171462586470.jpg", "说唱", "律动"],
["逃·下部", "宫阁", "即将上映", "https://p1.music.126.net/j-bJ51vZ5to1lO-WasHlUA==/109951164575637588.jpg", "R&B", "深夜"],
["天黑座", "余佳运", "Yu", "https://p1.music.126.net/FNe517XDsc0zl-6DGAv5Bw==/109951169510818444.jpg", "R&B", "深夜"],
["不对等天体", "余佳运", "不对等天体（洛希极限）", "https://p1.music.126.net/evJDIXVaX24QcItuI8IvyQ==/109951168154086582.jpg", "R&B", "苦情"],
["我的问题", "余佳运", "45m²", "https://p1.music.126.net/oQL-0W_Dxa74_zVJKwml3A==/109951171388657625.jpg", "R&B", "苦情"],
["距离", "余佳运", "余佳运 SINCE 1994", "https://p1.music.126.net/lQquBDnd1jVXU1W4lRVDQg==/109951164333148921.jpg", "R&B", "甜蜜"],
["天天", "余佳运", "YUN", "https://p1.music.126.net/LovAMQsRk5cfyeovshNXxQ==/109951164900454613.jpg", "R&B", "甜蜜"],
["最好的都给你", "余佳运", "最好的都给你", "https://p1.music.126.net/aWGUTl4_As2_xscP-3gRIQ==/109951168649371645.jpg", "R&B", "甜蜜"],
["再一起", "余佳运", "幸福三部曲", "https://p1.music.126.net/O6d7GYY3gp2uy8zehvcOjQ==/17699938184267410.jpg", "R&B", "浪漫"],
["我想", "余佳运", "幸福三部曲", "https://p1.music.126.net/O6d7GYY3gp2uy8zehvcOjQ==/17699938184267410.jpg", "R&B", "甜蜜"],
["九月底", "余佳运", "九月底", "https://p1.music.126.net/vN8ib5afmH3oUp8TYl5-ag==/109951163676876789.jpg", "R&B", "悲伤"],
["和你", "余佳运", "幸福三部曲", "https://p1.music.126.net/O6d7GYY3gp2uy8zehvcOjQ==/17699938184267410.jpg", "R&B", "甜蜜"],
["暗流", "石凯/万妮达Vinida Weng", "云海在唱歌", "https://p1.music.126.net/1KoFvbzFbE8WIuP3KcB0JQ==/109951171996198741.jpg", "说唱", "苦情"],
["解药", "YangYang", "解药", "https://p1.music.126.net/djyHwpfvdTVK8K5xCTSkDw==/109951168274623522.jpg", "说唱", "苦情"],
["裂缝", "刘兆宇/YangYang", "裂缝", "https://p1.music.126.net/YTNKAk1AKPRtrHBaMIfxOA==/109951168214555551.jpg", "说唱", "怀旧"],
["错觉", "YangYang", "错觉", "https://p1.music.126.net/Ge7w5_yQsCyEL5zZovi7cQ==/109951168944078611.jpg", "说唱", "悲伤"],
["Loft", "YangYang", "洛希极限·下", "https://p1.music.126.net/YhQpmK1Vm9LvTLI6QxE2qQ==/109951168171462695.jpg", "说唱", "怀旧"],
["透明轨迹", "YangYang", "透明轨迹", "https://p1.music.126.net/r7eOXnPnO4vUXQSD2qIOhQ==/109951174221997254.jpg", "说唱", "浪漫"],
["我转身时最爱你", "YangYang", "我转身时最爱你", "https://p1.music.126.net/17UBB3P5LRbt1A_iKPYEXA==/109951167896558025.jpg", "说唱", "甜蜜"],
["关机又关机", "YangYang", "关机又关机", "https://p1.music.126.net/9N6kdF_ezlkgzbLaqJQiOw==/109951169878106104.jpg", "说唱", "甜蜜"],
["哎呦喂", "YangYang", "哎呦喂", "https://p1.music.126.net/gtfTYAw4yIwiGED3F9S7pw==/109951172556264189.jpg", "说唱", "悲伤"],
["小说", "Aioz", "粉桃A (下)", "https://p1.music.126.net/ydfAmWlykIrj26usRPdxpQ==/109951168709048874.jpg", "说唱", "悲伤"],
["Darling", "Aioz", "Darling", "https://p1.music.126.net/HR1-YTbX9YE44uM2eB7smw==/109951170178731360.jpg", "说唱", "甜蜜"],
["祝她越来越好", "Aioz", "祝她越来越好", "https://p1.music.126.net/IlPKOICib9EnXXmIBwIjEw==/109951168719574151.jpg", "说唱", "悲伤"],
["10.21", "Aioz", "10.21", "https://p1.music.126.net/VyYDRJ4BBfxyBbMVnjpPFA==/109951166781901483.jpg", "说唱", "悲伤"],
["渐渐忘记", "Aioz/江楠", "渐渐忘记", "https://p1.music.126.net/uYwCWsemtYyxIp2LlVg1_g==/109951168892746100.jpg", "说唱", "苦情"],
["害怕失去你", "Aioz/YangYang", "害怕失去你", "https://p1.music.126.net/JSuoBJDUf0o6NykTk3BVaw==/109951167966129570.jpg", "说唱", "悲伤"],
["怎么交代", "Aioz/YangYang", "怎么交代", "https://p1.music.126.net/eAM1qPPuNgjZfvYiJkzGWA==/109951168567083030.jpg", "说唱", "苦情"],
["双鱼座&", "Aioz", "双鱼座&", "https://p1.music.126.net/NGSbunRmbluAVQtrJp_5wA==/109951168160592501.jpg", "说唱", "悲伤"],
["脏鸽子", "Aioz/Kevin罗凯文", "脏鸽子", "https://p1.music.126.net/mw4bwhZQMTxCd5lpnBa1Sg==/109951170504650702.jpg", "说唱", "深夜"],
["杰尼龟", "Aioz", "杰尼龟", "https://p1.music.126.net/Aep916gCutEsCnrPx-NCKg==/109951172451662813.jpg", "说唱", "悲伤"],
["雨越下越难听", "Aioz", "粉桃A", "https://p1.music.126.net/ykVCMRiOfxipDTL9-mdwpw==/109951167484082409.jpg", "说唱", "苦情"],
["泪汪汪", "YangYang/Aioz", "洛希极限·下", "https://p2.music.126.net/YhQpmK1Vm9LvTLI6QxE2qQ==/109951168171462695.jpg", "说唱", "悲伤"],
["是想你的声音啊2024", "制造热搜/果妹/江偌绮（傲七爷）/Aioz", "是想你的声音啊（说唱版）", "https://p2.music.126.net/Os2563_tbNGczFX48rxLag==/109951169660529805.jpg", "说唱", "深夜"],
["22秒", "Aioz", "22秒", "https://p2.music.126.net/IfFINzaq3yqFSOCiCJbauw==/109951166053751852.jpg", "说唱", "怀旧"],
["COCO", "Aioz/Young 7", "COCO", "https://p2.music.126.net/D4SECPgJuuUvczAGZzlYvg==/109951164857027870.jpg", "说唱", "悲伤"],
["痛快", "Aioz/董唧唧", "痛快", "https://p2.music.126.net/4d0TEEUvB9vjolovUiB0Vw==/109951164744024471.jpg", "说唱", "苦情"],
["算了吧", "Aioz/张天枢/刘思达", "算了吧", "https://p2.music.126.net/imN8WzDuirHVdFm4-E3ofA==/109951166871655381.jpg", "说唱", "悲伤"],
["飞鸟和鱼", "Aioz/Dobi", "Aioz≠林昭良", "https://p2.music.126.net/s-1BBFkcOuxp05yzFncrQA==/109951171393294632.jpg", "说唱", "苦情"],
["summer", "keshi", "skeletons", "https://p1.music.126.net/Owt6bcb6-DhbZLFzgOTN_Q==/109951165101891242.jpg", "R&B", "浪漫"],
["2 soon", "keshi", "2 soon", "https://p1.music.126.net/xB31iMXB9XwzStrPQzcrdw==/109951168789057630.jpg", "R&B", "深夜"],
["WANTCHU", "keshi", "WANTCHU", "https://p1.music.126.net/o7DvAnBJn5Q8RPUugfT6xw==/109951171811305053.jpg", "R&B", "甜蜜"],
["Jasmine", "蔡徐坤", "Jasmine", "https://p1.music.126.net/MWLetvss7WccGz_EOD4Gug==/109951171786908958.jpg", "流行", "甜蜜"],
["爱上你算我贱", "周汤豪", "爱上你算我贱", "https://p1.music.126.net/z1c2hDjlYLKLvgoodPGVzg==/109951167173074459.jpg", "流行", "苦情"],
["其实不难", "郑润泽", "旷野", "https://p1.music.126.net/72v2za9oaI5mVHeKYRt6Ag==/109951172485603658.jpg", "流行", "甜蜜"],
["白板", "郑润泽", "旷野", "https://p1.music.126.net/72v2za9oaI5mVHeKYRt6Ag==/109951172485603658.jpg", "流行", "怀旧"],
["城外", "郑润泽", "城外", "https://p1.music.126.net/-lf_WeSqPvYa0qpv42fqrA==/109951168623971110.jpg", "流行", "悲伤"],
["不见不离开", "郑润泽/队长", "梦游", "https://p1.music.126.net/Ws93IUrJGR_lK-QEsdKTWw==/109951168408373477.jpg", "流行", "苦情"],
["平行线", "郑润泽", "平行线", "https://p1.music.126.net/ql8Lg1GqriEAWtVJn_ht9A==/109951167901152912.jpg", "流行", "甜蜜"],
["你", "郑润泽", "你（正式版）", "https://p1.music.126.net/UQodR9nMBVmlwITxwKtKmA==/109951168044945922.jpg", "流行", "苦情"],
["绽放", "郑润泽", "梦游", "https://p1.music.126.net/Ws93IUrJGR_lK-QEsdKTWw==/109951168408373477.jpg", "流行", "深夜"],
["小胡同", "郑润泽", "小胡同", "https://p2.music.126.net/QsebYbDgQtKelH6r1iE2Fg==/109951167129280730.jpg", "流行", "怀旧"],
["瞬", "郑润泽", "瞬", "https://p2.music.126.net/rYmW2dKFseH2GYcVk8Lrqw==/109951168737879331.jpg", "流行", "悲伤"],
["雨天", "郑润泽", "雨天（你能体谅我有雨天）", "https://p2.music.126.net/z-6EbpX9ECByV0a5fRgM1Q==/109951168147822436.jpg", "流行", "怀旧"],
["夕阳落", "BlackTheDevil", "夕阳落", "https://p2.music.126.net/xSlv8eYx8HoakSO6irBBxw==/109951171914490247.jpg", "说唱", "苦情"],
["填满", "余佳运", "余佳运 SINCE 1994", "https://p2.music.126.net/lQquBDnd1jVXU1W4lRVDQg==/109951164333148921.jpg", "R&B", "苦情"],
["蓝月亮", "BlackTheDevil/K.Zoom钟麒", "蓝月亮", "https://p2.music.126.net/ctMilNulmpfGeabOE6rYzA==/109951169603025132.jpg", "说唱", "深夜"],
["二十岁的站台", "罗言", "我的雷雨季电台", "https://p2.music.126.net/dnLSfau7zTk0ys8_Gbhuyg==/109951174430244142.jpg", "说唱", "怀旧"],
["烟花的台词", "罗言", "我的雷雨季电台", "https://p2.music.126.net/dnLSfau7zTk0ys8_Gbhuyg==/109951174430244142.jpg", "说唱", "浪漫"],
["Hello（爱是怪兽）", "罗言", "Hello（爱是怪兽）", "https://p2.music.126.net/BV30NTVAyLPutJyTBmmhwg==/109951168168397127.jpg", "说唱", "甜蜜"],
["Don't worry about me", "罗言", "EXIT", "https://p2.music.126.net/Z1xqL3MF2UBXdNeGzr74Vw==/109951174430248246.jpg", "说唱", "律动"],
["我的世界一直下雨", "罗言", "我的雷雨季电台", "https://p2.music.126.net/dnLSfau7zTk0ys8_Gbhuyg==/109951174430244142.jpg", "说唱", "苦情"],
["洛希极限", "罗言", "我的雷雨季电台", "https://p2.music.126.net/dnLSfau7zTk0ys8_Gbhuyg==/109951174430244142.jpg", "说唱", "浪漫"],
["小白", "郑润泽/罗言", "小白", "https://p1.music.126.net/xcsukmv_qdz_0NfywJvYnA==/109951170299710628.jpg", "说唱", "怀旧"],
["该死的泪", "罗言", "泪海", "https://p1.music.126.net/bS0jy4Jbs4meC0yN7JplZA==/109951167638504717.jpg", "说唱", "悲伤"],
["一半晚安", "罗言", "EXIT", "https://p1.music.126.net/Z1xqL3MF2UBXdNeGzr74Vw==/109951174430248246.jpg", "说唱", "苦情"],
["后视镜", "罗言", "我的雷雨季电台", "https://p1.music.126.net/dnLSfau7zTk0ys8_Gbhuyg==/109951174430244142.jpg", "说唱", "深夜"],
["红", "罗言", "When the world is came，take it！", "https://p1.music.126.net/G-inyKjA-jO5MuOuV3g7Pg==/109951167027986653.jpg", "说唱", "悲伤"],
["魔咒", "TINY7", "魔咒", "https://p1.music.126.net/kTcpNhSyLO6yl6-UugDQsQ==/109951171496575241.jpg", "流行", "苦情"],
["天蝎座pt2", "罗言", "EXIT", "https://p1.music.126.net/Z1xqL3MF2UBXdNeGzr74Vw==/109951174430248246.jpg", "说唱", "甜蜜"],
["白色月季", "李佳隆/等一下就回家", "GUOXIA", "https://p1.music.126.net/pRNSwlB_DpMC1wy6CTEo9A==/109951169872282587.jpg", "说唱", "悲伤"],
["极乐鸟", "8bite", "极乐鸟", "https://p1.music.126.net/UEvPHAzL6-yWoCp_7z92wQ==/109951170514413932.jpg", "说唱", "悲伤"],
["世界末日", "KANNA BUSH/李佳隆", "世界末日", "https://p1.music.126.net/5Da3dvXxr59y2MitlFLszg==/109951165001164333.jpg", "说唱", "悲伤"],
["空白", "Pank/罗凯元", "空白", "https://p1.music.126.net/3_mlz_I-MpL6PhIpgrIcZg==/109951172864045980.jpg", "流行", "悲伤"],
["别说", "KIV", "别说", "https://p2.music.126.net/c2IVL9fwQYVbRXU4zp8OlA==/109951168699157239.jpg", "说唱", "甜蜜"],
["有雨有雨", "罗湘骏eiteen", "亚热带季风气候", "https://p2.music.126.net/Vic_UFBZRWLhcrhauSLUig==/109951171263610949.jpg", "流行", "悲伤"],
["圣诞雪", "罗湘骏eiteen", "圣诞雪", "https://p2.music.126.net/NgkzHmf1j3C6S1V3m9G7CQ==/109951168170315011.jpg", "流行", "悲伤"],
["心结", "罗湘骏eiteen", "心结", "https://p2.music.126.net/ZcN_dRqRMwr6OcD9AfM6TQ==/109951171500962481.jpg", "流行", "怀旧"],
["海盗和美人鱼", "白静晨", "低维度躯体改造", "https://p2.music.126.net/ceu4RDK93IlGwAy0I4MTrQ==/109951168772546979.jpg", "流行", "浪漫"],
["左转灯 (1000 Times +1)", "派伟俊/mac ova seas", "左转灯 (1000 Times +1)", "https://p2.music.126.net/ODlrxB8b_86bDZTuCXGK1w==/109951172153456358.jpg", "说唱", "怀旧"],
["凭什么爱我", "TINY7", "凭什么爱我", "https://p2.music.126.net/BAFNWQqRq4JpKHsF4ApG2w==/109951172145036797.jpg", "流行", "苦情"],
["雨水节拍", "ksovii", "pain is good", "https://p2.music.126.net/ydk21FIp7U_Hr6_gO45n4Q==/109951169225833087.jpg", "说唱", "悲伤"],
["到时说爱我", "step.jad依加", "到时说爱我", "https://p2.music.126.net/8y5ZgXQeHi-EAOaVr0UNuA==/109951172174653716.jpg", "R&B", "怀旧"],
["别对我说爱 （pt.2）", "Lucdm/Louis 1520", "别对我说爱（pt.2）", "https://p2.music.126.net/9f82YYKJEBixiaweUtZxag==/109951165885434448.jpg", "说唱", "怀旧"],
["illusion", "Louis 1520", "beginAgain", "https://p2.music.126.net/y3UYEJGzzN87Q81PmR_nyw==/109951170406493807.jpg", "说唱", "苦情"],
["BLACKBIRRRD", "GALI", "BLACKBIRRRD", "https://p2.music.126.net/BRyFf8XiO2QkkuSHAIQG8A==/109951172215978944.jpg", "说唱", "律动"],
["KNIFE LUV", "CranetheBlue/林姿辰", "KNIFE LUV", "https://p2.music.126.net/l_Rfrd9mlt3hz6aZ0yYUUA==/109951169544003956.jpg", "说唱", "苦情"],
["冬", "DRODUMANA/Tayii", "冬", "https://p2.music.126.net/kycTnoVqCJMwnlplar9viw==/109951169038644021.jpg", "说唱", "甜蜜"],
["底牌", "Max李玄/邹沛沛", "底牌", "https://p2.music.126.net/tkCa4swrYh3YJuunv_cHBQ==/109951169361114051.jpg", "流行", "甜蜜"],
["关于思念", "Max李玄", "关于思念", "https://p2.music.126.net/edi-ZdbfKiyJvNjm7r_dgQ==/109951170054112906.jpg", "流行", "怀旧"],
["明知故犯", "Max李玄", "失温", "https://p2.music.126.net/H2DFRdwP2y5SuCAn-Tuikw==/109951172568091306.jpg", "流行", "悲伤"],
["落花", "刘思鉴", "落花流水", "https://p2.music.126.net/uRFIfjeLnC7jpxCOui1EXg==/109951169438301980.jpg", "流行", "怀旧"],
["熊熊烈火", "张方钊/刘思鉴", "熊熊烈火", "https://p2.music.126.net/zQde_fyMKblQCURIvKDHYg==/109951169036371440.jpg", "说唱", "怀旧"],
["蚂蚁", "刘思鉴", "振作！！！！！", "https://p2.music.126.net/-CPNrXKZhQXjcJ93wt7ARw==/109951170379470042.jpg", "流行", "悲伤"],
["昼夜船", "刘思鉴", "巨像", "https://p2.music.126.net/0PvJsoEamiXVVhMdPdCBlA==/109951164857530519.jpg", "流行", "悲伤"],
["锚", "刘思鉴", "TOTEM（图腾）", "https://p2.music.126.net/HC0qtLUr3ciQSo-_q9SvwA==/109951168018756524.jpg", "流行", "深夜"],
["星河水手", "刘思鉴", "星河水手", "https://p2.music.126.net/5wEFzEGDOFtjEgUrAEAh0g==/109951169061350942.jpg", "流行", "浪漫"],
["爱也不爱", "刘思鉴", "爱也不爱", "https://p2.music.126.net/hrICpoQl8MfwZDNozCgvJg==/109951169174862863.jpg", "流行", "苦情"],
["说", "刘思鉴/孙盛希", "说", "https://p2.music.126.net/9IZ9_kabLPDngx8m3Y8k1w==/109951171124439504.jpg", "流行", "悲伤"],
["天空天空", "刘思鉴", "奇迹发生前的准备工作", "https://p2.music.126.net/-1qPFRYeq4i2UU4u24cjTw==/109951168942325756.jpg", "流行", "怀旧"],
["天使", "刘思鉴", "奇迹发生前的准备工作", "https://p2.music.126.net/-1qPFRYeq4i2UU4u24cjTw==/109951168942325756.jpg", "流行", "甜蜜"],
["耻辱柱", "刘思鉴", "奇迹发生前的准备工作", "https://p2.music.126.net/-1qPFRYeq4i2UU4u24cjTw==/109951168942325756.jpg", "流行", "悲伤"],
["茶花开了", "加木", "茶花开了", "https://p2.music.126.net/DAqvnuVmtZVoZbVDonoPdw==/109951172100232834.jpg", "说唱", "深夜"],
["Crush on (Acoustic version)", "李浩玮", "Crush on", "https://p2.music.126.net/iW4D4Vma-sXLvQ_xSsM7Jg==/109951164717959910.jpg", "R&B", "甜蜜"],
["胎记", "刘思鉴", "胎记", "https://p2.music.126.net/p_5hW_8muZmRMygKH26nFQ==/109951172802378991.jpg", "流行", "甜蜜"],
["Track Mode", "Lil Asian", "Million Chapter", "https://p2.music.126.net/C00xidcOhBYQyQMs-Uxa7w==/109951169215206645.jpg", "说唱", "律动"],
["轮廓", "邓裕兴XDar", "定格", "https://p2.music.126.net/1i03ZgMFlp-DK06SP-N7xg==/109951172100119830.jpg", "说唱", "浪漫"],
["跟悲伤结了帐", "Gareth.T/揽佬SKAI ISYOURGOD", "跟悲伤结了帐", "https://p2.music.126.net/gEVv2sCaUnFsx-Ts1hgF0g==/109951172202145861.jpg", "R&B", "悲伤"],
["早到的u", "Gareth.T", "THE PROTÉGÉ", "https://p2.music.126.net/8GkbKvNxycBiSrKKOdnp-w==/109951172929965724.jpg", "R&B", "甜蜜"],
["遇上你之前的我", "Gareth.T", "遇上你之前的我", "https://p2.music.126.net/nmObDg4QpFxM_U8Fqap-Wg==/109951169481923010.jpg", "R&B", "怀旧"],
["去北极忘记你", "Gareth.T", "去北极忘记你", "https://p1.music.126.net/5bZYAmUKMqiUK9K7kDi5Jg==/109951169718000739.jpg", "R&B", "悲伤"],
["颜色", "Gareth.T", "颜色", "https://p1.music.126.net/NBYS2W-x3p2IVNvHMcylMg==/109951170940524301.jpg", "R&B", "浪漫"],
["Wet", "ayin印/SASIOVERLXRD", "Swag&Dollar", "https://p1.music.126.net/t5igsqtbpTrd6_xf_sMoDg==/109951173075194425.jpg", "说唱", "律动"],
["其实我会痛", "TINY7", "其实我会痛", "https://p1.music.126.net/QGsFLChmf5_vzxq0VK3Ydg==/109951173108055169.jpg", "流行", "苦情"],
["favorite", "ØZI", "favorite", "https://p1.music.126.net/lX8JNgGHlfg8T5DFLGnH1w==/109951173062062510.jpg", "R&B", "甜蜜"],
["彩虹", "刘思鉴", "振作！！！！！", "https://p1.music.126.net/-CPNrXKZhQXjcJ93wt7ARw==/109951170379470042.jpg", "流行", "悲伤"],
["单程票", "派伟俊", "单程票", "https://p1.music.126.net/S2szS3AlJKhtU9JFpjX9QQ==/109951172720764873.jpg", "流行", "悲伤"],
["玻璃", "Gareth.T", "玻璃", "https://p1.music.126.net/MSKoQP60up7v3y1P1d3JIQ==/109951173234747322.jpg", "R&B", "甜蜜"],
["留不住你", "ayin印", "二驴子传奇！ 2 DONKEY LEGEND！", "https://p1.music.126.net/yParyDMoqy2jPwpSFqQwtQ==/109951171084962064.jpg", "流行", "悲伤"],
["乡下的老鼠", "罗言", "乡下的老鼠", "https://p1.music.126.net/w5z7sWFrC3-UyoBp8KoIsA==/109951173326685974.jpg", "说唱", "悲伤"],
["Stay With Me Tonight", "Nxmad诺曼德/RICOTSOHOT", "致弥赛亚 ToMessiah", "https://p1.music.126.net/4Vu44vmqqtvRZu_GiQWwQA==/109951169233206101.jpg", "说唱", "深夜"],
["车窗爱 （Wind Luv.）", "Oce For张曦", "车窗爱（Wind Luv）", "https://p1.music.126.net/yPDhMMJcRg0RHB4rSyMxpA==/109951173141893498.jpg", "说唱", "浪漫"],
["客客气气 COURTESY", "鹤 The Crane", "客客气气 COURTESY", "https://p1.music.126.net/UXlpqz7PA3NjOQEI5M2V4Q==/109951173439332650.jpg", "R&B", "甜蜜"],
["小行星（B612）", "Max李玄", "Wanderer", "https://p1.music.126.net/YZXknEIrx2wkXjaMFBe0Sw==/109951173529858446.jpg", "流行", "苦情"],
["你在哪？", "elong/Lil Morty", "Yellow ELong", "https://p1.music.126.net/K7XYOwgInGEf1_vlB5DxFw==/109951165817578371.jpg", "说唱", "甜蜜"],
["全世界失眠", "刘思鉴/沙一汀EL", "发生在闷热夏天", "https://p1.music.126.net/q42-aVxqYwK1kCYsVVsWbA==/109951173729275424.jpg", "说唱", "深夜"],
["画殇", "刘思鉴", "发生在闷热夏天", "https://p1.music.126.net/q42-aVxqYwK1kCYsVVsWbA==/109951173729275424.jpg", "流行", "悲伤"],
["时间零", "刘思鉴", "发生在闷热夏天", "https://p1.music.126.net/q42-aVxqYwK1kCYsVVsWbA==/109951173729275424.jpg", "流行", "苦情"],
["无足鸟", "ZEBIII/口", "ANGELIC", "https://p1.music.126.net/fDOxZTKOM3CR58q_QPFLlg==/109951173909070966.jpg", "说唱", "悲伤"],
["坐上北上的列车", "方适", "重复的日常", "https://p1.music.126.net/kRMiPiQeUXd34k30rhqaSQ==/109951172973089921.jpg", "流行", "深夜"],
["这个我爱你没救（Gnasche）", "Max李玄", "Wanderer", "https://p1.music.126.net/YZXknEIrx2wkXjaMFBe0Sw==/109951173529858446.jpg", "流行", "甜蜜"],
["回到你身边 (不插电)", "h3R3", "回到你身边 (不插电)", "https://p1.music.126.net/NATCr9m970rbX0FHJEbScw==/109951174276609108.jpg", "说唱", "苦情"],
["有我呢", "郭一凡", "重返地球", "https://p1.music.126.net/v_Xh_oLlkrW8Ptp1f6EAmQ==/109951173774936819.jpg", "流行", "甜蜜"],
["ON调", "吉他张/TOYOKI", "ON调", "https://p1.music.126.net/2V3RFJhaBm0l4WoH_jnYUg==/109951174350198817.jpg", "流行", "律动"],
["悄悄话", "刘思鉴/后弦", "发生在闷热夏天", "https://p1.music.126.net/q42-aVxqYwK1kCYsVVsWbA==/109951173729275424.jpg", "流行", "悲伤"],
["雪化作泪滴 (Old Tape)", "Cheeze/Trazzy/雾明", "雪化作泪滴 (Old Tape)", "https://p1.music.126.net/E1O_Vqj8BFZWf-WxiOHJRw==/109951174189111463.jpg", "R&B", "悲伤"],
["很怪很怪", "周言赫", "很怪很怪", "https://p1.music.126.net/KzT1DAj4_ORYUk2JqfM0yw==/109951174087146169.jpg", "流行", "悲伤"],
["否极泰来", "FAMAS/泰格西", "双手紧握麦克风", "https://p1.music.126.net/v34B7oHeB45N8RITJHC1BA==/109951172322973848.jpg", "说唱", "律动"],
["垃圾桶", "袁一琦", "116", "https://p1.music.126.net/fu8Gk64EAgBRsKX9QX8TsQ==/109951166600915264.jpg", "流行", "甜蜜"],
["Baller", "Hidoyard", "莲華", "https://p2.music.126.net/yGULj_TeBtqGgfwe4UukEg==/109951173696189647.jpg", "流行", "律动"],
["中国热", "UDG Records/Hidoyard", "UDG FRESHMAN 2026 SHOW", "https://p2.music.126.net/yIco-8o-eq6P5CQ7ybIv-Q==/109951174087306724.jpg", "流行", "怀旧"],
["莲花", "Hidoyard", "莲華", "https://p2.music.126.net/yGULj_TeBtqGgfwe4UukEg==/109951173696189647.jpg", "流行", "律动"],
["终于等到花开", "Hidoyard", "莲華", "https://p2.music.126.net/yGULj_TeBtqGgfwe4UukEg==/109951173696189647.jpg", "流行", "怀旧"],
["星星", "Hidoyard", "星星", "https://p2.music.126.net/iv0__yK5DQMdurBitXZWDQ==/109951174155516729.jpg", "流行", "浪漫"],
["跪下", "江辰", "跪下", "https://p2.music.126.net/mWFH-YKLvRtVMWAu14HqPw==/109951171021316153.jpg", "流行", "深夜"],
["锈 (我们两个都拉过勾)", "江辰", "瘾", "https://p2.music.126.net/Kc9SWUoUlrcf7tPihgap-A==/109951170169444876.jpg", "流行", "苦情"],
["伞", "江辰", "相机", "https://p2.music.126.net/nl3_xgb3EkQ8E_PBPeKxSg==/109951172477768747.jpg", "流行", "苦情"],
["成全", "江辰", "成全", "https://p2.music.126.net/KEyTobXu64eE_5XKe1Wtsw==/109951174306188045.jpg", "流行", "悲伤"],
["示弱", "Viima/redwhite", "示弱", "https://p2.music.126.net/a0hIzmnKGPtiFj1PFB0oDg==/109951172868475525.jpg", "说唱", "苦情"],
["软肋", "Viima", "软肋", "https://p2.music.126.net/C9zPpKJb0GzU3QhjghI5NA==/109951174317758804.jpg", "说唱", "悲伤"],
];
/* ===== 服务同步：线上读同源 admin.json（管理员发布后所有设备看到同一版）；
直接双击本地文件时读本机 127.0.0.1:8000 的服务 ===== */
var ADM_API = (location.protocol === 'http:' || location.protocol === 'https:')
? 'api/admin'
: 'http://127.0.0.1:8000/api/admin';
var SYNC_SRC = (location.protocol === 'http:' || location.protocol === 'https:')
? 'admin.json'
: 'http://127.0.0.1:8000/api/admin';
(function(){
var body = null;
try{
var xhr = new XMLHttpRequest();
xhr.open('GET', SYNC_SRC + '?_=' + Date.now(), false);
xhr.send(null);
if(xhr.status === 200 && xhr.responseText) body = JSON.parse(xhr.responseText);
}catch(err){ body = null; }
if(!body || !body.songs) return;
var dirty = '0', expect = 0;
try{ dirty = localStorage.getItem('dada-dirty') || '0'; }catch(e){}
try{ expect = +(localStorage.getItem('dada-expect') || 0); }catch(e){}
/* 自己刚发布、CDN 还没换新：先用手上这份，别被旧版盖掉 */
if(dirty === '1' && (+body.updated || 0) < expect) return;
try{
localStorage.setItem('dada-songs-v2', JSON.stringify(body.songs));
if(body.hidden) localStorage.setItem('dada-hidden-v2', JSON.stringify(body.hidden));
if(body.copy) localStorage.setItem('dada-copy-v1', JSON.stringify(body.copy));
localStorage.setItem('dada-dirty', '0');
localStorage.removeItem('dada-expect');
}catch(e){}
})();
/* ===== 数据源：管理员改过的歌单优先，其次用内置 RAW_SONGS ===== */
function admRead(key, dft){
try{ const v = JSON.parse(localStorage.getItem(key)); return v == null ? dft : v; }catch(err){ return dft; }
}
const ADMIN_SONGS = admRead('dada-songs-v2', null);
const ADMIN_HIDDEN = admRead('dada-hidden-v2', []);
const SONG_SRC = (Array.isArray(ADMIN_SONGS) && ADMIN_SONGS.length) ? ADMIN_SONGS : RAW_SONGS;
const SONG_ART_HOT = {"陶喆\u0001Susan 说": 16, "沙一汀EL\u0001普通女孩": 0, "沙一汀EL\u0001所以你睡了没": 2, "金海心\u0001阳光下的星星": 0, "Gibb-Z黄泽\u0001陪着你走": 1, "ICE杨长青\u0001陪着你走": 4, "沈以诚\u0001形容": 0, "KnowKnow\u0001坦白": 4, "莫文蔚\u0001慢慢喜欢你": 4, "杜宣达\u0001想你就写信": 15, "Alec Benjamin\u0001你的目光 (The Way You Felt)": 1, "是的麦克雷\u0001情感问题": 1, "王澳楠EVE\u0001请和这样的我恋爱吧": 0, "UDG Records\u0001医生": 3, "Yoyi\u0001医生": 4, "花儿乐队\u0001我们能不能不分手": 0, "王力宏\u0001大城小爱(Live)": 6, "en（王翊恩）\u0001心跳": 20, "张震岳\u0001再见": 4, "张震岳\u0001爱我别走": 3, "张震岳\u0001路口": 9, "张震岳\u0001小宇": 2, "张震岳\u0001思念是一种病": 1, "蔡健雅\u0001思念是一种病": 8, "方大同\u0001才二十三": 3, "陶喆\u0001月亮代表谁的心": 18, "陶喆\u0001Angel": 17, "陶喆\u0001寂寞的季节": 14, "梁淞Tsong\u0001不如不见面": 0, "鬼鬼_非凡Gus\u0001不如不见面": 0, "张震岳\u0001迷途羔羊": 0, "马思唯\u0001阿姆斯特丹": 21, "KnowKnow\u0001阿姆斯特丹": 6, "Higher Brothers\u0001阿姆斯特丹": 5, "马思唯\u0001Coco Elva Tia": 0, "JZlee\u0001Coco Elva Tia": 0, "火鸡\u0001爱不单行": 5, "菲菲公主（陆绮菲）\u0001第57次取消发送": 0, "逃跑计划\u0001一万次悲伤": 2, "呆呆破\u0001一直很安静": 5, "杨丞琳\u0001雨爱": 0, "NIAN424\u0001珍珠": 0, "Ty.\u0001珍珠": 7, "虎皮蛋\u0001从此以后": 2, "TC\u0001Leave Me Alone（寂寞作伴）": 1, "菲道尔\u0001WMXGHZYSQN": 5, "黄安\u0001新鸳鸯蝴蝶梦": 0, "郭顶\u0001我们俩": 0, "金润吉\u0001再次爱上你": 0, "侃迪kandi\u0001COCO": 1, "许嵩\u0001幻听": 1, "方大同\u0001红豆": 6, "王澳楠EVE\u0001拜托拜托": 5, "KUAN\u0001Jessiya": 0, "kkluv\u0001甜甜圈": 1, "CashTrippy\u0001南风": 19, "沧桑Cang333\u0001公路商店（issue）": 1, "Vital马睿骋\u0001公路商店（issue）": 0, "余佳运\u0001情话": 11, "侯东Holdon\u000199%": 3, "野生三十\u0001漩涡": 20, "呆呆破\u0001收藏": 2, "满舒克\u0001Lost ": 0, "Jony J\u0001Lost ": 0, "Y.Z.H于哲浩\u0001巴陵戏": 3, "李晨曦Chrisulous\u0001巴陵戏": 4, "李大奔BENZO\u0001告白": 5, "罗福兴\u0001洗剪吹": 0, "水皮波\u0001洗剪吹": 0, "河北吴孟达\u0001洗剪吹": 38, "马赛克\u0001霓虹甜心": 0, "齐晨\u0001那栋楼": 1, "鹿晗\u0001敏感 (LH x Z.TAO)": 5, "黄子韬\u0001敏感 (LH x Z.TAO)": 0, "王安宇\u0001想自由": 0, "en（王翊恩）\u0001几分之几": 33, "en（王翊恩）\u0001你不知道的事": 0, "en（王翊恩）\u0001情歌": 7, "en（王翊恩）\u0001同花顺": 11, "江源东\u0001下雨天的每一晚": 6, "安洛贤\u0001依赖": 13, "MIKO\u0001依赖": 2, "探长\u0001坏杀手": 0, "二硕\u0001猜": 0, "J. Sheon\u0001输情歌": 1, "队长\u0001NUNA": 8, "step.jad依加\u0001半情歌": 8, "step.jad依加\u0001赶路的蝴蝶": 16, "李佳隆\u0001赶路的蝴蝶": 8, "h3R3\u0001我要你别离开": 20, "丁肆Dicey\u0001有，没有": 1, "蔡琴\u0001南屏晚钟 (Remastered)": 4, "王若琳\u0001亲密爱人": 2, "李子豪(HtFR)\u0001R.": 1, "大喜\u0001R.": 0, "张国政\u0001爱丫爱丫": 0, "User116\u0001背对背 (feat. scarletchoir)": 0, "scarletchoir\u0001背对背 (feat. scarletchoir)": 0, "李子豪(HtFR)\u0001H.": 0, "hush！\u0001第三人称": 0, "陈小春\u00010932": 5, "step.jad依加\u0001思念病": 2, "Gen Neo\u0001从今以后": 3, "YELLOW黄宣\u0001怪天气": 0, "9m88\u0001怪天气": 0, "方大同\u0001小小虫": 21, "谟西Mercy\u0001年轮": 25, "谟西Mercy\u0001夜访吸血鬼": 31, "P-Kid\u0001夜访吸血鬼": 6, "柳戈\u0001温热蝙蝠日记Acoustic": 0, "Gordon Flanders\u0001他一定比我好": 7, "桃德李Todd Li\u0001抢先": 8, "刘思鉴\u0001太久": 12, "桃德李Todd Li\u0001太久": 3, "REDBOI\u0001八都坊": 20, "张洢豪\u0001小雨预告": 5, "刘思鉴\u0001在你身边就失去超能力": 11, "李学仕\u0001我知道（IKNOW）": 13, "Alvin艾尔文\u0001我知道（IKNOW）": 1, "Sapling\u0001我知道（IKNOW）": 6, "CashMoon\u0001我知道（IKNOW）": 24, "聚星未来\u0001我知道（IKNOW）": 0, "周兴哲\u0001挚友": 5, "周兴哲\u0001你，好不好？": 2, "周兴哲\u0001怎么了": 1, "TizzyT\u0001飞船失事": 9, "TizzyT\u0001噩梦": 4, "TizzyT\u0001冷战": 3, "万妮达Vinida Weng\u0001冷战": 2, "TizzyT\u000199": 0, "万妮达Vinida Weng\u0001Wanna be with you": 40, "陈令韬\u0001输入法打可爱按第五": 0, "Nxmad诺曼德\u0001Say goodbye": 0, "VEEZiE李魏西\u0001Tell Me You Love Me": 17, "THOME\u0001Julie": 8, "THOME\u00011 AM": 3, "ØZI\u0001If Only...": 3, "青井\u0001直到我": 0, "sunkis 宋秉勤\u0001trust me": 0, "ZERONE\u0001抬头": 1, "焦阿琳\u0001抬头": 0, "康熙\u0001抬头": 5, "火鸡\u0001真爱失踪庆典": 32, "buckit 陈楒潼\u0001和你的对话我不想排练": 0, "火鸡\u0001小城": 3, "Matt吕彦良\u0001雨": 2, "Matt吕彦良\u0001夏夜晴朗的晚上": 4, "Matt吕彦良\u0001飞": 3, "Matt吕彦良\u0001小心温差": 1, "Milie\u0001梨涡": 0, "赵珂\u0001没理由怪你": 2, "暴躁的兔子\u0001圈养玫瑰": 7, "那奇沃夫\u0001Hey Baby Abr": 11, "RICHNOMADIC\u0001结疤（Prod. JpBeatz)": 13, "功夫胖KUNGFU-PEN\u0001飞飞": 6, "KEY.L刘聪\u0001飞飞": 8, "THE-BETA\u0001飞飞": 0, "CashTrippy\u0001LuvisDrug": 5, "KKECHO\u0001LuvisDrug": 3, "太帅了花\u0001遇见我算是你背时": 3, "Copy\u0001遇见我算是你背时": 13, "徐浩城\u0001遇见我算是你背时": 0, "Toryondacloud\u0001绫波丽": 0, "江皓南\u0001想转阴": 12, "Aaron Young\u0001不亏不欠": 1, "曲甲\u0001草原上的姑娘": 42, "YOUNG13DBABY\u0001草原上的姑娘": 18, "曲甲\u0001格桑花": 13, "wweimm微米\u0001格桑花": 3, "曲甲\u0001Without U": 12, "曲甲\u0001for ya（男声版）": 11, "曲甲\u0001加了你的微信你不理我": 9, "曲甲\u0001给时间一点时间": 7, "Dobi\u0001珍宝": 33, "制造热搜\u0001无人提起": 5, "Dobi\u0001无人提起": 14, "Dobi\u0001雨靴": 11, "Dobi\u0001我宝贝": 9, "队长\u0001炊烟": 17, "Dobi\u0001炊烟": 3, "SSr\u0001桃花劫": 1, "Dobi\u0001桃花劫": 2, "饺子\u0001桃花劫": 3, "ljz329\u0001桃花劫": 13, "A1 TRIP\u0001Truthfully": 1, "Dobi\u0001Truthfully": 0, "陈柯霓（CHENge）\u0001算主角": 1, "Dobi\u0001算主角": 10, "Lucdm\u0001今晚的星星也很亮": 2, "Ulena\u0001今晚的星星也很亮": 1, "Lukie.Y\u0001那一种": 5, "Lukie.Y\u0001竹篮打水": 0, "杜宣达\u0001说好的爱呢": 23, "杨继森7up\u0001受罪（So sick）": 2, "才昂仁增\u0001藏式情歌": 0, "Oliver Jiang\u0001侠盗猎爱手": 1, "NoLabelCrew\u0001侠盗猎爱手": 1, "王子明\u0001末日": 6, "黄恺\u0001Waiting for Love": 0, "Ice Paper\u0001中间人": 1, "Ice Paper\u0001楼顶": 10, "Lil Howcy\u0001楼顶": 0, "李大奔BENZO\u0001颜如玉": 0, "Yaoanzhu\u0001夏日桑格利亚": 12, "YKEY\u0001不在乎": 33, "YKEY\u0001你不应该离开我（不插电版）": 22, "YKEY\u0001怎么会": 9, "YKEY\u000100:01": 6, "YKEY\u0001抑郁": 1, "CashTrippy\u0001万古药": 9, "niney\u0001喜头悲尾": 1, "恒星\u0001喜头悲尾": 4, "BOBBYNOPEACE\u0001奢侈品": 2, "火鸡\u0001泪桥": 2, "yilun!\u0001乐透 Lötto": 8, "Brian Cheng\u0001我的阁楼": 12, "BOBBYNOPEACE\u0001無视 Ft.JinJiBeWater隼": 8, "JinJiBeWater_隼\u0001無视 Ft.JinJiBeWater隼": 12, "荨麻疹\u0001不想听你哭": 11, "Mosedontbesilly\u00013000": 0, "Top Barry\u00013000": 17, "INDEcompany\u00013000": 13, "柳戈\u0001温热蝙蝠日记（钢琴版）": 5, "ZERONE\u0001刀子嘴豆腐心": 0, "SASIOVERLXRD\u0001___(Prod.AIRAVATA)": 3, "SASIOVERLXRD\u0001人马(Prod.TrezBOIGrout)": 40, "SASIOVERLXRD\u0001玛奇玛 (Prod.muto)": 7, "SASIOVERLXRD\u0001偷心": 1, "连麻Swimming\u0001偷心": 1, "张方钊\u0001真心话就是大冒险 (Ft.河北Ye)": 8, "河北吴孟达\u0001真心话就是大冒险 (Ft.河北Ye)": 4, "张方钊\u0001真心话就是大冒险": 8, "河北吴孟达\u0001我像一个傻瓜（Frowned blueface）": 0, "张方钊\u0001我像一个傻瓜（Frowned blueface）": 3, "张方钊\u0001龙卷风": 36, "河北吴孟达\u0001龙卷风": 5, "WASTED CLUB\u0001龙卷风": 0, "王子明\u0001计划里": 0, "WYAN王毓千\u0001计划里": 0, "丁世光\u0001如果我们当时一起会怎么样": 4, "丁世光\u0001月食(The Weeping Woman)": 7, "丁世光\u0001瘦子": 0, "Yaoanzhu\u0001天台爱": 4, "GNO\u0001天台爱": 0, "Yaoanzhu\u0001仲夏之夜你从星空奔向我的眼睛（Prod.Pink)": 20, "Ranhot\u0001仲夏之夜你从星空奔向我的眼睛（Prod.Pink)": 1, "Yaoanzhu\u0001忧乐美 (Feat.JinJiBeWater隼)": 8, "Yaoanzhu\u0001Hola señorita (Prod.by SH)": 6, "xxxmiracle\u0001Hola señorita (Prod.by SH)": 27, "Yaoanzhu\u0001养猪": 38, "A1 TRIP\u0001雪梨花开": 27, "Kevin罗凯文\u0001雪梨花开": 27, "Yaoanzhu\u0001雪梨花开": 25, "罗言\u0001小地方大梦想 (Live)": 15, "JinJiBeWater_隼\u0001小地方大梦想 (Live)": 14, "三火flame\u0001如果我只是张焱 谁会爱我真切": 32, "三火flame\u0001白桃花": 13, "沧桑Cang333\u0001海蚀崖": 9, "沧桑Cang333\u0001晚自修后": 20, "Kevin罗凯文\u0001晚自修后": 8, "三火flame\u0001被你骗 和你吻": 0, "沧桑Cang333\u0001被你骗 和你吻": 2, "YKEY\u0001别再找我的麻烦": 34, "梁硕 SHEK\u0001别再找我的麻烦": 1, "姚御正Zed\u0001Be alone": 0, "沧桑Cang333\u0001最近 也不是最近": 7, "三火flame\u0001最近 也不是最近": 2, "Top Barry\u0001Marry": 1, "INDEcompany\u0001Marry": 1, "BlackC\u0001为什么还不来": 3, "Karencici\u0001爱你但说不出口": 0, "胥睿\u0001玫瑰的花季": 11, "1CEKary艾斯凯瑞\u0001面具ARIA": 6, "Tlatre特雷西\u0001面具ARIA": 9, "颜人中\u0001处处遗憾": 34, "颜人中\u0001有可能的夜晚": 17, "颜人中\u0001很需要": 13, "颜人中\u0001孤单心事": 10, "颜人中\u0001下一个天亮": 8, "颜人中\u0001某年某月某天": 9, "颜人中\u0001My love": 6, "颜人中\u0001祝你爱我到天荒地老": 7, "VaVa毛衍七\u0001祝你爱我到天荒地老": 0, "颜人中\u0001你想要的": 5, "颜人中\u0001夏夜最后的烟火": 4, "颜人中\u0001有些": 3, "颜人中\u0001我只能离开": 2, "颜人中\u0001晚安": 1, "颜人中\u0001嗜好": 0, "虎皮蛋\u0001刻在心底的你": 10, "虎皮蛋\u0001淤泥pt.2": 8, "虎皮蛋\u0001PUA": 6, "沧桑Cang333\u0001PUA": 11, "Starling8\u0001PUA": 2, "虎皮蛋\u0001轻描淡写": 1, "DRODUMANA\u0001轻描淡写": 1, "虎皮蛋\u0001细嚼慢咽": 5, "曲甲\u0001细嚼慢咽": 5, "沧桑Cang333\u0001细嚼慢咽": 10, "有三\u0001唯一": 0, "TizzyT\u0001唯一": 7, "贾格JuggShots\u0001沦陷": 0, "KEST\u0001胆小鬼（Shy Girl）": 0, "余佳运\u0001发火": 32, "王子为\u0001梦话": 0, "大D(DLyn)\u0001草履虫": 20, "罗森涛\u0001我的爱没前奏": 2, "温政贤\u0001值得": 5, "绵阳STAR\u0001死疙瘩Pt.2": 6, "康熙\u0001死疙瘩Pt.2": 2, "绵阳STAR\u0001你幸福了那我呢": 9, "柴行敏\u0001你幸福了那我呢": 7, "那奇沃夫\u0001小小宇": 26, "yihuik苡慧\u0001小小宇": 26, "Show K\u0001雨季秘密": 0, "高旭\u0001无一幸免": 13, "高旭\u0001冻结的诺言": 7, "高旭\u0001普鲁斯特效应": 4, "高旭\u0001不做你的朋友": 1, "王子明\u0001公主偏头痛": 15, "高旭\u0001清醒梦": 30, "AnsrJ\u0001清醒梦": 5, "WiFi歪歪\u0001慢冷": 1, "Mikey-18\u0001慢冷": 1, "极品贵公子\u0001你抱着我掉眼泪": 0, "1CEKary艾斯凯瑞\u0001你抱着我掉眼泪": 0, "吴炳文\u0001迷失的黑夜": 9, "sea蕊\u0001迷失的黑夜": 3, "h3R3\u0001失约海2.0": 12, "吴炳文\u0001失约海2.0": 1, "sea蕊\u0001独行侠+爱如潮水（remix）": 0, "吴炳文\u0001独行侠+爱如潮水（remix）": 2, "吴炳文\u0001心动": 36, "叶明净\u0001夜色滚烫": 0, "ICE杨长青\u0001雨下一整夜": 22, "SFNT\u0001都市霓虹": 0, "TizzyT\u0001都市霓虹": 26, "有三\u0001都市霓虹": 1, "HEAT J\u0001都市霓虹": 0, "Crazy C\u0001都市霓虹": 0, "THE-BETA\u0001天亮就要走": 1, "功夫胖KUNGFU-PEN\u0001天亮就要走": 10, "陈一豪Clear\u0001天亮就要走": 2, "Kimmick\u0001天亮就要走": 0, "INDEcompany\u0001天亮就要走": 19, "Vansdaddy\u0001千禧年圣诞最后一夜": 34, "董唧唧\u0001暴雨": 5, "mac ova seas\u0001人为财死 鸟为食亡": 13, "mac ova seas\u0001丘比特": 10, "mac ova seas\u0001My Back": 7, "mac ova seas\u0001LET ME LUV U": 4, "付思遥\u0001LET ME LUV U": 3, "Vansdaddy\u0001华语流行金曲2024": 11, "黄格雷\u0001华语流行金曲2024": 8, "Vansdaddy\u0001讴歌": 0, "DeeZoo\u0001我最喜欢冷天气": 0, "Vansdaddy\u0001文城": 4, "mac ova seas\u0001文城": 11, "曹格\u0001寂寞寂寞不好": 0, "ZAVIS\u0001Puerto Rico": 2, "SETI\u0001Forget it （feat. Mac Ova Seas）": 0, "mac ova seas\u0001Forget it （feat. Mac Ova Seas）": 1, "庄淇玟(29#)\u0001昨夜风今宵月": 0, "Vinz-T\u0001杨过": 0, "Vinz-T\u0001Know My Name": 6, "MacDiego迪椰果\u0001Know My Name": 0, "宫阁\u0001逃·下部": 17, "余佳运\u0001天黑座": 48, "余佳运\u0001不对等天体": 20, "余佳运\u0001我的问题": 18, "余佳运\u0001距离": 13, "余佳运\u0001天天": 9, "余佳运\u0001最好的都给你": 5, "余佳运\u0001再一起": 4, "余佳运\u0001我想": 3, "余佳运\u0001九月底": 1, "余佳运\u0001和你": 0, "石凯\u0001暗流": 0, "万妮达Vinida Weng\u0001暗流": 4, "YangYang\u0001解药": 43, "YangYang\u0001裂缝": 30, "YangYang\u0001错觉": 24, "YangYang\u0001Loft": 14, "YangYang\u0001透明轨迹": 11, "YangYang\u0001我转身时最爱你": 6, "YangYang\u0001关机又关机": 1, "YangYang\u0001哎呦喂": 0, "Aioz\u0001渐渐忘记": 45, "江楠\u0001渐渐忘记": 5, "Aioz\u0001害怕失去你": 31, "YangYang\u0001害怕失去你": 9, "Aioz\u0001怎么交代": 33, "YangYang\u0001怎么交代": 10, "Aioz\u0001双鱼座&": 27, "Aioz\u0001脏鸽子": 24, "Kevin罗凯文\u0001脏鸽子": 3, "Aioz\u0001杰尼龟": 18, "Aioz\u0001雨越下越难听": 17, "YangYang\u0001泪汪汪": 3, "Aioz\u0001泪汪汪": 8, "制造热搜\u0001是想你的声音啊2024": 1, "果妹\u0001是想你的声音啊2024": 2, "江偌绮（傲七爷）\u0001是想你的声音啊2024": 3, "Aioz\u0001是想你的声音啊2024": 6, "Aioz\u000122秒": 2, "Aioz\u0001COCO": 3, "Young 7\u0001COCO": 0, "Aioz\u0001痛快": 4, "董唧唧\u0001痛快": 1, "Aioz\u0001算了吧": 0, "张天枢\u0001算了吧": 0, "刘思达\u0001算了吧": 0, "Aioz\u0001飞鸟和鱼": 19, "Dobi\u0001飞鸟和鱼": 6, "keshi\u0001summer": 8, "keshi\u00012 soon": 1, "keshi\u0001WANTCHU": 2, "蔡徐坤\u0001Jasmine": 3, "周汤豪\u0001爱上你算我贱": 1, "郑润泽\u0001其实不难": 49, "郑润泽\u0001白板": 36, "郑润泽\u0001城外": 27, "郑润泽\u0001不见不离开": 18, "队长\u0001不见不离开": 6, "郑润泽\u0001平行线": 11, "郑润泽\u0001你": 4, "郑润泽\u0001绽放": 6, "郑润泽\u0001小胡同": 5, "郑润泽\u0001瞬": 3, "郑润泽\u0001雨天": 13, "BlackTheDevil\u0001夕阳落": 0, "BlackTheDevil\u0001蓝月亮": 5, "K.Zoom钟麒\u0001蓝月亮": 5, "罗言\u0001二十岁的站台": 29, "罗言\u0001烟花的台词": 25, "罗言\u0001Hello（爱是怪兽）": 21, "罗言\u0001Don't worry about me": 20, "罗言\u0001我的世界一直下雨": 18, "罗言\u0001洛希极限": 17, "郑润泽\u0001小白": 33, "罗言\u0001小白": 10, "罗言\u0001该死的泪": 9, "罗言\u0001一半晚安": 6, "罗言\u0001后视镜": 4, "罗言\u0001红": 0, "TINY7\u0001魔咒": 5, "罗言\u0001天蝎座pt2": 41, "李佳隆\u0001白色月季": 7, "等一下就回家\u0001白色月季": 2, "8bite\u0001极乐鸟": 22, "KANNA BUSH\u0001世界末日": 3, "李佳隆\u0001世界末日": 22, "Pank\u0001空白": 2, "罗凯元\u0001空白": 0, "KIV\u0001别说": 19, "罗湘骏eiteen\u0001有雨有雨": 19, "罗湘骏eiteen\u0001圣诞雪": 2, "罗湘骏eiteen\u0001心结": 5, "白静晨\u0001海盗和美人鱼": 3, "派伟俊\u0001左转灯 (1000 Times +1)": 0, "mac ova seas\u0001左转灯 (1000 Times +1)": 0, "TINY7\u0001凭什么爱我": 3, "ksovii\u0001雨水节拍": 2, "step.jad依加\u0001到时说爱我": 13, "Lucdm\u0001别对我说爱 （pt.2）": 0, "Louis 1520\u0001别对我说爱 （pt.2）": 7, "Louis 1520\u0001illusion": 13, "GALI\u0001BLACKBIRRRD": 10, "CranetheBlue\u0001KNIFE LUV": 6, "林姿辰\u0001KNIFE LUV": 1, "DRODUMANA\u0001冬": 3, "Tayii\u0001冬": 0, "Max李玄\u0001底牌": 1, "邹沛沛\u0001底牌": 2, "Max李玄\u0001关于思念": 3, "Max李玄\u0001明知故犯": 0, "刘思鉴\u0001落花": 41, "刘思鉴\u0001熊熊烈火": 36, "刘思鉴\u0001蚂蚁": 31, "刘思鉴\u0001昼夜船": 30, "刘思鉴\u0001锚": 24, "刘思鉴\u0001星河水手": 23, "刘思鉴\u0001爱也不爱": 16, "刘思鉴\u0001说": 14, "孙盛希\u0001说": 8, "刘思鉴\u0001天空天空": 7, "刘思鉴\u0001天使": 1, "刘思鉴\u0001耻辱柱": 0, "加木\u0001茶花开了": 9, "李浩玮\u0001Crush on (Acoustic version)": 5, "刘思鉴\u0001胎记": 15, "Lil Asian\u0001Track Mode": 44, "邓裕兴XDar\u0001轮廓": 1, "Gareth.T\u0001跟悲伤结了帐": 11, "揽佬SKAI ISYOURGOD\u0001跟悲伤结了帐": 0, "Gareth.T\u0001早到的u": 9, "Gareth.T\u0001遇上你之前的我": 4, "Gareth.T\u0001去北极忘记你": 2, "Gareth.T\u0001颜色": 1, "ayin印\u0001Wet": 0, "SASIOVERLXRD\u0001Wet": 26, "TINY7\u0001其实我会痛": 4, "ØZI\u0001favorite": 6, "派伟俊\u0001单程票": 2, "Gareth.T\u0001玻璃": 0, "ayin印\u0001留不住你": 1, "罗言\u0001乡下的老鼠": 19, "Nxmad诺曼德\u0001Stay With Me Tonight": 2, "RICOTSOHOT\u0001Stay With Me Tonight": 0, "Oce For张曦\u0001车窗爱 （Wind Luv.）": 2, "鹤 The Crane\u0001客客气气 COURTESY": 0, "Max李玄\u0001小行星（B612）": 29, "elong\u0001你在哪？": 1, "刘思鉴\u0001全世界失眠": 6, "沙一汀EL\u0001全世界失眠": 11, "刘思鉴\u0001画殇": 43, "刘思鉴\u0001时间零": 9, "ZEBIII\u0001无足鸟": 0, "口\u0001无足鸟": 1, "方适\u0001坐上北上的列车": 0, "Max李玄\u0001这个我爱你没救（Gnasche）": 7, "h3R3\u0001回到你身边 (不插电)": 5, "郭一凡\u0001有我呢": 0, "吉他张\u0001ON调": 0, "TOYOKI\u0001ON调": 1, "刘思鉴\u0001悄悄话": 5, "后弦\u0001悄悄话": 1, "Trazzy\u0001雪化作泪滴 (Old Tape)": 0, "雾明\u0001雪化作泪滴 (Old Tape)": 0, "周言赫\u0001很怪很怪": 0, "FAMAS\u0001否极泰来": 0, "泰格西\u0001否极泰来": 7, "袁一琦\u0001垃圾桶": 0, "Hidoyard\u0001Baller": 4, "UDG Records\u0001中国热": 1, "Hidoyard\u0001中国热": 3, "Hidoyard\u0001莲花": 2, "Hidoyard\u0001终于等到花开": 1, "Hidoyard\u0001星星": 0, "江辰\u0001跪下": 24, "江辰\u0001锈 (我们两个都拉过勾)": 2, "江辰\u0001伞": 1, "江辰\u0001成全": 0, "Viima\u0001示弱": 10, "redwhite\u0001示弱": 11, "Viima\u0001软肋": 5, "bi8bo\u0001shut up": 1, "Kc\u0001霓虹旅店": 1, "Kc\u0001戒断反应": 2, "张方钊\u0001洗剪吹": 38, "Cheeze\u0001雪化作泪滴 (Old Tape)": 0, "Cheeze\u0001八都坊": 7, "Steven\u0001小韫": 9, "NaCho\u0001漂流": 18, "Choco\u0001轻描淡写": 0, "Lil Morty\u0001你在哪？": 0};
const SONG_RANK = {"Susan 说\u0001陶喆": 0, "普通女孩\u0001沙一汀EL": 0, "所以你睡了没\u0001沙一汀EL": 0, "阳光下的星星\u0001金海心": 0, "陪着你走\u0001Gibb-Z黄泽/ICE杨长青": 0, "形容\u0001沈以诚": 0, "坦白\u0001KnowKnow": 0, "慢慢喜欢你\u0001莫文蔚": 0, "想你就写信\u0001杜宣达": 0, "你的目光 (The Way You Felt)\u0001Alec Benjamin": 0, "情感问题\u0001是的麦克雷": 0, "请和这样的我恋爱吧\u0001王澳楠EVE": 0, "医生\u0001UDG Records/Yoyi": 0, "我们能不能不分手\u0001花儿乐队": 0, "大城小爱(Live)\u0001王力宏": 0, "心跳\u0001en（王翊恩）": 0, "再见\u0001张震岳": 0, "爱我别走\u0001张震岳": 0, "路口\u0001张震岳": 0, "小宇\u0001张震岳": 0, "思念是一种病\u0001张震岳/蔡健雅": 0, "才二十三\u0001方大同": 0, "月亮代表谁的心\u0001陶喆": 0, "Angel\u0001陶喆": 0, "寂寞的季节\u0001陶喆": 0, "不如不见面\u0001梁淞Tsong/鬼鬼_非凡Gus": 0, "迷途羔羊\u0001张震岳": 0, "阿姆斯特丹\u0001马思唯/KnowKnow/Higher Brothers": 0, "Coco Elva Tia\u0001马思唯/JZlee": 0, "爱不单行\u0001火鸡": 0, "第57次取消发送\u0001菲菲公主（陆绮菲）": 0, "一万次悲伤\u0001逃跑计划": 0, "一直很安静\u0001呆呆破": 0, "雨爱\u0001杨丞琳": 0, "珍珠\u0001NIAN424/Ty.": 0, "从此以后\u0001虎皮蛋": 0, "Leave Me Alone（寂寞作伴）\u0001TC": 0, "WMXGHZYSQN\u0001菲道尔": 0, "新鸳鸯蝴蝶梦\u0001黄安": 0, "我们俩\u0001郭顶": 0, "只你\u0001颜人中": 0, "再次爱上你\u0001金润吉": 0, "COCO\u0001侃迪kandi": 0, "幻听\u0001许嵩": 0, "红豆\u0001方大同": 0, "拜托拜托\u0001王澳楠EVE": 0, "Jessiya\u0001KUAN": 0, "甜甜圈\u0001kkluv": 0, "南风\u0001CashTrippy": 0, "公路商店（issue）\u0001沧桑Cang333/Vital马睿骋": 0, "情话\u0001余佳运": 0, "99%\u0001侯东Holdon": 0, "漩涡\u0001野生三十": 0, "收藏\u0001呆呆破": 0, "shut up\u0001bi8bo": 0, "Lost \u0001满舒克/Jony J": 0, "巴陵戏\u0001Y.Z.H于哲浩/李晨曦Chrisulous": 0, "告白\u0001李大奔BENZO": 0, "戒断反应\u0001Kc": 0, "霓虹旅店\u0001Kc": 0, "洗剪吹\u0001张方钊/罗福兴/水皮波/河北吴孟达": 0, "霓虹甜心\u0001马赛克": 0, "那栋楼\u0001齐晨": 0, "敏感 (LH x Z.TAO)\u0001鹿晗/黄子韬": 0, "想自由\u0001王安宇": 0, "几分之几\u0001en（王翊恩）": 0, "你不知道的事\u0001en（王翊恩）": 0, "情歌\u0001en（王翊恩）": 0, "同花顺\u0001en（王翊恩）": 0, "HK NIGHT\u0001Lil Asian": 0, "下雨天的每一晚\u0001江源东": 0, "依赖\u0001安洛贤/MIKO": 0, "坏杀手\u0001探长": 0, "猜\u0001二硕": 0, "输情歌\u0001J. Sheon": 0, "Layla蕾拉\u0001张杰": 0, "NUNA\u0001队长": 0, "半情歌\u0001step.jad依加": 0, "赶路的蝴蝶\u0001step.jad依加/李佳隆": 0, "我要你别离开\u0001h3R3": 0, "有，没有\u0001h3R3/丁肆Dicey": 0, "南屏晚钟 (Remastered)\u0001蔡琴": 0, "亲密爱人\u0001王若琳": 0, "R.\u0001李子豪(HtFR)/大喜": 0, "爱丫爱丫\u0001张国政": 0, "背对背 (feat. scarletchoir)\u0001User116/scarletchoir": 0, "H.\u0001李子豪(HtFR)": 0, "第三人称\u0001hush！": 0, "0932\u0001陈小春": 0, "思念病\u0001step.jad依加": 0, "从今以后\u0001Gen Neo": 0, "怪天气\u0001YELLOW黄宣/9m88": 0, "小小虫\u0001方大同": 0, "年轮\u0001谟西Mercy": 0, "夜访吸血鬼\u0001谟西Mercy/P-Kid/邓典果DDG": 0, "温热蝙蝠日记Acoustic\u0001柳戈": 0, "他一定比我好\u0001Gordon Flanders": 0, "抢先\u0001桃德李Todd Li": 0, "太久\u0001刘思鉴/桃德李Todd Li": 0, "八都坊\u0001Cheeze/REDBOI": 0, "小雨预告\u0001张洢豪": 0, "在你身边就失去超能力\u0001刘思鉴": 0, "我知道（IKNOW）\u0001李学仕/Alvin艾尔文/Sapling/CashMoon/聚星未来": 0, "挚友\u0001周兴哲": 0, "你，好不好？\u0001周兴哲": 0, "怎么了\u0001周兴哲": 0, "飞船失事\u0001TizzyT": 0, "噩梦\u0001TizzyT": 0, "冷战\u0001TizzyT/万妮达Vinida Weng": 0, "99\u0001TizzyT": 0, "有种EMO版\u0001江辰": 0, "Wanna be with you\u0001TizzyT/万妮达Vinida Weng": 0, "输入法打可爱按第五\u0001陈令韬": 0, "Say goodbye\u0001Nxmad诺曼德": 0, "Tell Me You Love Me\u0001VEEZiE李魏西": 0, "我听见雨的呼吸\u0001YKEY": 0, "Julie\u0001THOME": 0, "1 AM\u0001THOME": 0, "If Only...\u0001ØZI": 0, "直到我\u0001青井": 0, "trust me\u0001sunkis 宋秉勤": 0, "抬头\u0001ZERONE/焦阿琳/康熙": 0, "真爱失踪庆典\u0001火鸡": 0, "和你的对话我不想排练\u0001buckit 陈楒潼": 0, "小城\u0001火鸡": 0, "雨\u0001Matt吕彦良": 0, "夏夜晴朗的晚上\u0001Matt吕彦良": 0, "飞\u0001Matt吕彦良": 0, "小心温差\u0001Matt吕彦良": 0, "梨涡\u0001Milie": 0, "没理由怪你\u0001赵珂": 0, "圈养玫瑰\u0001暴躁的兔子": 0, "Hey Baby Abr\u0001那奇沃夫": 0, "结疤（Prod. JpBeatz)\u0001RICHNOMADIC": 0, "飞飞\u0001功夫胖KUNGFU-PEN/KEY.L刘聪/THE-BETA": 0, "LuvisDrug\u0001CashTrippy/KKECHO": 0, "遇见我算是你背时\u0001太帅了花/Copy/徐浩城": 0, "绫波丽\u0001Toryondacloud": 0, "想转阴\u0001江皓南": 0, "不亏不欠\u0001Aaron Young": 0, "草原上的姑娘\u0001曲甲/YOUNG13DBABY": 0, "格桑花\u0001曲甲/wweimm微米": 0, "Without U\u0001曲甲": 0, "for ya（男声版）\u0001曲甲": 0, "加了你的微信你不理我\u0001曲甲": 0, "给时间一点时间\u0001曲甲": 0, "珍宝\u0001Dobi": 0, "无人提起\u0001制造热搜/果妹/Dobi": 0, "雨靴\u0001Dobi": 0, "我宝贝\u0001Dobi": 0, "炊烟\u0001队长/Dobi": 0, "桃花劫\u0001SSr/Dobi/饺子/ljz329": 0, "Truthfully\u0001A1 TRIP/Dobi": 0, "算主角\u0001陈柯霓（CHENge）/Dobi": 0, "今晚的星星也很亮\u0001Lucdm/Ulena": 0, "那一种\u0001Lukie.Y": 0, "竹篮打水\u0001Lukie.Y": 0, "说好的爱呢\u0001杜宣达": 0, "受罪（So sick）\u0001杨继森7up": 0, "藏式情歌\u0001才昂仁增": 0, "侠盗猎爱手\u0001Oliver Jiang/NoLabelCrew": 0, "小韫\u0001Steven": 0, "末日\u0001王子明": 0, "Waiting for Love\u0001黄恺": 0, "中间人\u0001Ice Paper": 0, "楼顶\u0001Ice Paper/Lil Howcy": 0, "漂流\u0001NaCho": 0, "颜如玉\u0001李大奔BENZO": 0, "夏日桑格利亚\u0001Yaoanzhu/Taisheng Music": 0, "不在乎\u0001YKEY": 0, "你不应该离开我（不插电版）\u0001YKEY": 0, "怎么会\u0001YKEY": 0, "00:01\u0001YKEY": 0, "抑郁\u0001YKEY": 0, "万古药\u0001CashTrippy": 0, "喜头悲尾\u0001niney/恒星": 0, "奢侈品\u0001BOBBYNOPEACE": 0, "泪桥\u0001火鸡": 0, "乐透 Lötto\u0001yilun!": 0, "我的阁楼\u0001Brian Cheng": 0, "無视 Ft.JinJiBeWater隼\u0001BOBBYNOPEACE/JinJiBeWater_隼": 0, "不想听你哭\u0001荨麻疹": 0, "3000\u0001Mosedontbesilly/Top Barry/INDEcompany": 0, "温热蝙蝠日记（钢琴版）\u0001柳戈": 0, "刀子嘴豆腐心\u0001ZERONE/Top Barry": 0, "___(Prod.AIRAVATA)\u0001SASIOVERLXRD": 0, "人马(Prod.TrezBOIGrout)\u0001SASIOVERLXRD": 0, "玛奇玛 (Prod.muto)\u0001SASIOVERLXRD": 0, "偷心\u0001SASIOVERLXRD/连麻Swimming": 0, "真心话就是大冒险 (Ft.河北Ye)\u0001张方钊/河北吴孟达": 0, "真心话就是大冒险\u0001张方钊": 0, "我像一个傻瓜（Frowned blueface）\u0001河北吴孟达/张方钊": 0, "龙卷风\u0001张方钊/河北吴孟达/WASTED CLUB": 0, "计划里\u0001王子明/WYAN王毓千": 0, "如果我们当时一起会怎么样\u0001丁世光": 0, "月食(The Weeping Woman)\u0001丁世光": 0, "瘦子\u0001丁世光": 0, "天台爱\u0001Yaoanzhu/GNO": 0, "仲夏之夜你从星空奔向我的眼睛（Prod.Pink)\u0001Yaoanzhu/Ranhot": 0, "忧乐美 (Feat.JinJiBeWater隼)\u0001Yaoanzhu/JinJiBeWater_隼": 0, "Hola señorita (Prod.by SH)\u0001Yaoanzhu/xxxmiracle": 0, "养猪\u0001Yaoanzhu": 0, "雪梨花开\u0001A1 TRIP/Kevin罗凯文/Yaoanzhu": 0, "小地方大梦想 (Live)\u0001罗言/JinJiBeWater_隼": 0, "如果我只是张焱 谁会爱我真切\u0001三火flame": 0, "白桃花\u0001三火flame": 0, "海蚀崖\u0001沧桑Cang333": 0, "晚自修后\u0001沧桑Cang333/Kevin罗凯文": 0, "被你骗 和你吻\u0001三火flame/沧桑Cang333": 0, "别再找我的麻烦\u0001YKEY/梁硕 SHEK": 0, "Be alone\u0001姚御正Zed": 0, "最近 也不是最近\u0001沧桑Cang333/三火flame": 0, "Marry\u0001Top Barry/INDEcompany": 0, "为什么还不来\u0001BlackC": 0, "爱你但说不出口\u0001Karencici": 0, "玫瑰的花季\u0001胥睿": 0, "面具ARIA\u00011CEKary艾斯凯瑞/Tlatre特雷西": 0, "处处遗憾\u0001颜人中": 0, "有可能的夜晚\u0001颜人中": 0, "很需要\u0001颜人中": 0, "孤单心事\u0001颜人中": 0, "下一个天亮\u0001颜人中": 0, "某年某月某天\u0001颜人中": 0, "My love\u0001颜人中": 0, "祝你爱我到天荒地老\u0001颜人中/VaVa毛衍七": 0, "你想要的\u0001颜人中": 0, "夏夜最后的烟火\u0001颜人中": 0, "有些\u0001颜人中": 0, "我只能离开\u0001颜人中": 0, "晚安\u0001颜人中": 0, "嗜好\u0001颜人中": 0, "刻在心底的你\u0001虎皮蛋": 0, "淤泥pt.2\u0001虎皮蛋": 0, "PUA\u0001虎皮蛋/沧桑Cang333/Starling8": 0, "轻描淡写\u0001虎皮蛋/Choco/DRODUMANA": 0, "细嚼慢咽\u0001虎皮蛋/曲甲/沧桑Cang333": 0, "唯一\u0001有三/TizzyT": 0, "沦陷\u0001贾格JuggShots": 0, "胆小鬼（Shy Girl）\u0001KEST": 0, "不断Part2（h3R3 remix）\u0001h3R3": 0, "发火\u0001余佳运": 0, "圣尼古拉斯的雪天\u0001刘思鉴": 0, "梦话\u0001王子为": 0, "草履虫\u0001大D(DLyn)": 0, "三心二意\u0001刘思鉴": 0, "我的爱没前奏\u0001罗森涛": 0, "值得\u0001温政贤": 0, "曈\u0001刘思鉴": 0, "龙卷风摧毁停车场\u0001刘思鉴": 0, "死疙瘩Pt.2\u0001绵阳STAR/康熙": 0, "你幸福了那我呢\u0001绵阳STAR/柴行敏": 0, "小小宇\u0001那奇沃夫/yihuik苡慧": 0, "雨季秘密\u0001Show K": 0, "无一幸免\u0001高旭": 0, "冻结的诺言\u0001高旭": 0, "普鲁斯特效应\u0001高旭": 0, "不做你的朋友\u0001高旭": 0, "公主偏头痛\u0001王子明": 0, "清醒梦\u0001高旭/AnsrJ": 0, "慢冷\u0001WiFi歪歪/Mikey-18": 0, "你抱着我掉眼泪\u0001极品贵公子/1CEKary艾斯凯瑞": 0, "迷失的黑夜\u0001吴炳文/sea蕊": 0, "失约海2.0\u0001h3R3/吴炳文": 0, "独行侠+爱如潮水（remix）\u0001sea蕊/吴炳文": 0, "心动\u0001吴炳文": 0, "夜色滚烫\u0001叶明净": 0, "雨下一整夜\u0001ICE杨长青": 0, "都市霓虹\u0001SFNT/TizzyT/有三/HEAT J/Crazy C": 0, "天亮就要走\u0001THE-BETA/功夫胖KUNGFU-PEN/陈一豪Clear/Kimmick/INDEcompany": 0, "千禧年圣诞最后一夜\u0001Vansdaddy": 0, "暴雨\u0001董唧唧": 0, "人为财死 鸟为食亡\u0001mac ova seas": 0, "丘比特\u0001mac ova seas": 0, "My Back\u0001mac ova seas": 0, "LET ME LUV U\u0001mac ova seas/付思遥": 0, "华语流行金曲2024\u0001Vansdaddy/黄格雷": 0, "讴歌\u0001Vansdaddy": 0, "我最喜欢冷天气\u0001DeeZoo": 0, "文城\u0001Vansdaddy/mac ova seas": 0, "寂寞寂寞不好\u0001曹格": 0, "Puerto Rico\u0001ZAVIS": 0, "Forget it （feat. Mac Ova Seas）\u0001SETI/mac ova seas": 0, "昨夜风今宵月\u0001庄淇玟(29#)": 0, "杨过\u0001Vinz-T": 0, "Know My Name\u0001Vinz-T/MacDiego迪椰果": 0, "逃·下部\u0001宫阁": 0, "天黑座\u0001余佳运": 0, "不对等天体\u0001余佳运": 0, "我的问题\u0001余佳运": 0, "距离\u0001余佳运": 0, "天天\u0001余佳运": 0, "最好的都给你\u0001余佳运": 0, "再一起\u0001余佳运": 0, "我想\u0001余佳运": 0, "九月底\u0001余佳运": 0, "和你\u0001余佳运": 0, "暗流\u0001石凯/万妮达Vinida Weng": 0, "解药\u0001YangYang": 0, "裂缝\u0001刘兆宇/YangYang": 0, "错觉\u0001YangYang": 0, "Loft\u0001YangYang": 0, "透明轨迹\u0001YangYang": 0, "我转身时最爱你\u0001YangYang": 0, "关机又关机\u0001YangYang": 0, "哎呦喂\u0001YangYang": 0, "小说\u0001Aioz": 0, "Darling\u0001Aioz": 0, "祝她越来越好\u0001Aioz": 0, "10.21\u0001Aioz": 0, "渐渐忘记\u0001Aioz/江楠": 0, "害怕失去你\u0001Aioz/YangYang": 0, "怎么交代\u0001Aioz/YangYang": 0, "双鱼座&\u0001Aioz": 0, "脏鸽子\u0001Aioz/Kevin罗凯文": 0, "杰尼龟\u0001Aioz": 0, "雨越下越难听\u0001Aioz": 0, "泪汪汪\u0001YangYang/Aioz": 0, "是想你的声音啊2024\u0001制造热搜/果妹/江偌绮（傲七爷）/Aioz": 0, "22秒\u0001Aioz": 0, "COCO\u0001Aioz/Young 7": 0, "痛快\u0001Aioz/董唧唧": 0, "算了吧\u0001Aioz/张天枢/刘思达": 0, "飞鸟和鱼\u0001Aioz/Dobi": 0, "summer\u0001keshi": 0, "2 soon\u0001keshi": 0, "WANTCHU\u0001keshi": 0, "Jasmine\u0001蔡徐坤": 0, "爱上你算我贱\u0001周汤豪": 0, "其实不难\u0001郑润泽": 0, "白板\u0001郑润泽": 0, "城外\u0001郑润泽": 0, "不见不离开\u0001郑润泽/队长": 0, "平行线\u0001郑润泽": 0, "你\u0001郑润泽": 0, "绽放\u0001郑润泽": 0, "小胡同\u0001郑润泽": 0, "瞬\u0001郑润泽": 0, "雨天\u0001郑润泽": 0, "夕阳落\u0001BlackTheDevil": 0, "填满\u0001余佳运": 0, "蓝月亮\u0001BlackTheDevil/K.Zoom钟麒": 0, "二十岁的站台\u0001罗言": 0, "烟花的台词\u0001罗言": 0, "Hello（爱是怪兽）\u0001罗言": 0, "Don't worry about me\u0001罗言": 0, "我的世界一直下雨\u0001罗言": 0, "洛希极限\u0001罗言": 0, "小白\u0001郑润泽/罗言": 0, "该死的泪\u0001罗言": 0, "一半晚安\u0001罗言": 0, "后视镜\u0001罗言": 0, "红\u0001罗言": 0, "魔咒\u0001TINY7": 0, "天蝎座pt2\u0001罗言": 0, "白色月季\u0001李佳隆/等一下就回家": 0, "极乐鸟\u00018bite": 0, "世界末日\u0001KANNA BUSH/李佳隆": 0, "空白\u0001Pank/罗凯元": 0, "别说\u0001KIV": 0, "有雨有雨\u0001罗湘骏eiteen": 0, "圣诞雪\u0001罗湘骏eiteen": 0, "心结\u0001罗湘骏eiteen": 0, "海盗和美人鱼\u0001白静晨": 0, "左转灯 (1000 Times +1)\u0001派伟俊/mac ova seas": 0, "凭什么爱我\u0001TINY7": 0, "雨水节拍\u0001ksovii": 0, "到时说爱我\u0001step.jad依加": 0, "别对我说爱 （pt.2）\u0001Lucdm/Louis 1520": 0, "illusion\u0001Louis 1520": 0, "BLACKBIRRRD\u0001GALI": 0, "KNIFE LUV\u0001CranetheBlue/林姿辰": 0, "冬\u0001DRODUMANA/Tayii": 0, "底牌\u0001Max李玄/邹沛沛": 0, "关于思念\u0001Max李玄": 0, "明知故犯\u0001Max李玄": 0, "落花\u0001刘思鉴": 0, "熊熊烈火\u0001张方钊/刘思鉴": 0, "蚂蚁\u0001刘思鉴": 0, "昼夜船\u0001刘思鉴": 0, "锚\u0001刘思鉴": 0, "星河水手\u0001刘思鉴": 0, "爱也不爱\u0001刘思鉴": 0, "说\u0001刘思鉴/孙盛希": 0, "天空天空\u0001刘思鉴": 0, "天使\u0001刘思鉴": 0, "耻辱柱\u0001刘思鉴": 0, "茶花开了\u0001加木": 0, "Crush on (Acoustic version)\u0001李浩玮": 0, "胎记\u0001刘思鉴": 0, "Track Mode\u0001Lil Asian": 0, "轮廓\u0001邓裕兴XDar": 0, "跟悲伤结了帐\u0001Gareth.T/揽佬SKAI ISYOURGOD": 0, "早到的u\u0001Gareth.T": 0, "遇上你之前的我\u0001Gareth.T": 0, "去北极忘记你\u0001Gareth.T": 0, "颜色\u0001Gareth.T": 0, "Wet\u0001ayin印/SASIOVERLXRD": 0, "其实我会痛\u0001TINY7": 0, "favorite\u0001ØZI": 0, "彩虹\u0001刘思鉴": 0, "单程票\u0001派伟俊": 0, "玻璃\u0001Gareth.T": 0, "留不住你\u0001ayin印": 0, "乡下的老鼠\u0001罗言": 0, "Stay With Me Tonight\u0001Nxmad诺曼德/RICOTSOHOT": 0, "车窗爱 （Wind Luv.）\u0001Oce For张曦": 0, "客客气气 COURTESY\u0001鹤 The Crane": 0, "小行星（B612）\u0001Max李玄": 0, "你在哪？\u0001elong/Lil Morty": 0, "全世界失眠\u0001刘思鉴/沙一汀EL": 0, "画殇\u0001刘思鉴": 0, "时间零\u0001刘思鉴": 0, "无足鸟\u0001ZEBIII/口": 0, "坐上北上的列车\u0001方适": 0, "这个我爱你没救（Gnasche）\u0001Max李玄": 0, "回到你身边 (不插电)\u0001h3R3": 0, "有我呢\u0001郭一凡": 0, "ON调\u0001吉他张/TOYOKI": 0, "悄悄话\u0001刘思鉴/后弦": 0, "雪化作泪滴 (Old Tape)\u0001Cheeze/Trazzy/雾明": 0, "很怪很怪\u0001周言赫": 0, "否极泰来\u0001FAMAS/泰格西": 0, "垃圾桶\u0001袁一琦": 0, "Baller\u0001Hidoyard": 0, "中国热\u0001UDG Records/Hidoyard": 0, "莲花\u0001Hidoyard": 0, "终于等到花开\u0001Hidoyard": 0, "星星\u0001Hidoyard": 0, "跪下\u0001江辰": 0, "锈 (我们两个都拉过勾)\u0001江辰": 0, "伞\u0001江辰": 0, "成全\u0001江辰": 0, "示弱\u0001Viima/redwhite": 0, "软肋\u0001Viima": 0};
const SONG_HOT = {"Susan 说\u0001陶喆": 100.0, "普通女孩\u0001沙一汀EL": 100.0, "所以你睡了没\u0001沙一汀EL": 100.0, "阳光下的星星\u0001金海心": 100.0, "陪着你走\u0001Gibb-Z黄泽/ICE杨长青": 100.0, "形容\u0001沈以诚": 100.0, "坦白\u0001KnowKnow": 100.0, "慢慢喜欢你\u0001莫文蔚": 100.0, "想你就写信\u0001杜宣达": 100.0, "你的目光 (The Way You Felt)\u0001Alec Benjamin": 100.0, "情感问题\u0001是的麦克雷": 95.0, "请和这样的我恋爱吧\u0001王澳楠EVE": 95.0, "医生\u0001UDG Records/Yoyi": 100.0, "我们能不能不分手\u0001花儿乐队": 100.0, "大城小爱(Live)\u0001王力宏": 100.0, "心跳\u0001en（王翊恩）": 40.0, "再见\u0001张震岳": 100.0, "爱我别走\u0001张震岳": 100.0, "路口\u0001张震岳": 100.0, "小宇\u0001张震岳": 100.0, "思念是一种病\u0001张震岳/蔡健雅": 100.0, "才二十三\u0001方大同": 100.0, "月亮代表谁的心\u0001陶喆": 100.0, "Angel\u0001陶喆": 100.0, "寂寞的季节\u0001陶喆": 100.0, "不如不见面\u0001梁淞Tsong/鬼鬼_非凡Gus": 100.0, "迷途羔羊\u0001张震岳": 100.0, "阿姆斯特丹\u0001马思唯/KnowKnow/Higher Brothers": 100.0, "Coco Elva Tia\u0001马思唯/JZlee": 100.0, "爱不单行\u0001火鸡": 100.0, "第57次取消发送\u0001菲菲公主（陆绮菲）": 100.0, "一万次悲伤\u0001逃跑计划": 100.0, "一直很安静\u0001呆呆破": 100.0, "雨爱\u0001杨丞琳": 100.0, "珍珠\u0001NIAN424/Ty.": 100.0, "从此以后\u0001虎皮蛋": 100.0, "Leave Me Alone（寂寞作伴）\u0001TC": 100.0, "WMXGHZYSQN\u0001菲道尔": 90.0, "新鸳鸯蝴蝶梦\u0001黄安": 100.0, "我们俩\u0001郭顶": 100.0, "只你\u0001颜人中": 90.0, "再次爱上你\u0001金润吉": 100.0, "COCO\u0001侃迪kandi": 100.0, "幻听\u0001许嵩": 100.0, "红豆\u0001方大同": 100.0, "拜托拜托\u0001王澳楠EVE": 100.0, "Jessiya\u0001KUAN": 90.0, "甜甜圈\u0001kkluv": 100.0, "南风\u0001CashTrippy": 100.0, "公路商店（issue）\u0001沧桑Cang333/Vital马睿骋": 100.0, "情话\u0001余佳运": 100.0, "99%\u0001侯东Holdon": 95.0, "漩涡\u0001野生三十": 90.0, "收藏\u0001呆呆破": 100.0, "shut up\u0001bi8bo": 35.0, "Lost \u0001满舒克/Jony J": 100.0, "巴陵戏\u0001Y.Z.H于哲浩/李晨曦Chrisulous": 100.0, "告白\u0001李大奔BENZO": 100.0, "戒断反应\u0001Kc": 95.0, "霓虹旅店\u0001Kc": 95.0, "洗剪吹\u0001张方钊/罗福兴/水皮波/河北吴孟达": 85.0, "霓虹甜心\u0001马赛克": 100.0, "那栋楼\u0001齐晨": 100.0, "敏感 (LH x Z.TAO)\u0001鹿晗/黄子韬": 100.0, "想自由\u0001王安宇": 100.0, "几分之几\u0001en（王翊恩）": 95.0, "你不知道的事\u0001en（王翊恩）": 100.0, "情歌\u0001en（王翊恩）": 10.0, "同花顺\u0001en（王翊恩）": 15.0, "HK NIGHT\u0001Lil Asian": 50.0, "下雨天的每一晚\u0001江源东": 75.0, "依赖\u0001安洛贤/MIKO": 90.0, "坏杀手\u0001探长": 100.0, "猜\u0001二硕": 100.0, "输情歌\u0001J. Sheon": 100.0, "Layla蕾拉\u0001张杰": 100.0, "NUNA\u0001队长": 100.0, "半情歌\u0001step.jad依加": 100.0, "赶路的蝴蝶\u0001step.jad依加/李佳隆": 100.0, "我要你别离开\u0001h3R3": 100.0, "有，没有\u0001h3R3/丁肆Dicey": 95.0, "南屏晚钟 (Remastered)\u0001蔡琴": 100.0, "亲密爱人\u0001王若琳": 100.0, "R.\u0001李子豪(HtFR)/大喜": 100.0, "爱丫爱丫\u0001张国政": 90.0, "背对背 (feat. scarletchoir)\u0001User116/scarletchoir": 100.0, "H.\u0001李子豪(HtFR)": 100.0, "第三人称\u0001hush！": 100.0, "0932\u0001陈小春": 100.0, "思念病\u0001step.jad依加": 100.0, "从今以后\u0001Gen Neo": 95.0, "怪天气\u0001YELLOW黄宣/9m88": 100.0, "小小虫\u0001方大同": 100.0, "年轮\u0001谟西Mercy": 65.0, "夜访吸血鬼\u0001谟西Mercy/P-Kid/邓典果DDG": 65.0, "温热蝙蝠日记Acoustic\u0001柳戈": 100.0, "他一定比我好\u0001Gordon Flanders": 95.0, "抢先\u0001桃德李Todd Li": 95.0, "太久\u0001刘思鉴/桃德李Todd Li": 100.0, "八都坊\u0001Cheeze/REDBOI": 60.0, "小雨预告\u0001张洢豪": 85.0, "在你身边就失去超能力\u0001刘思鉴": 100.0, "我知道（IKNOW）\u0001李学仕/Alvin艾尔文/Sapling/CashMoon/聚星未来": 85.0, "挚友\u0001周兴哲": 100.0, "你，好不好？\u0001周兴哲": 100.0, "怎么了\u0001周兴哲": 100.0, "飞船失事\u0001TizzyT": 100.0, "噩梦\u0001TizzyT": 100.0, "冷战\u0001TizzyT/万妮达Vinida Weng": 100.0, "99\u0001TizzyT": 100.0, "有种EMO版\u0001江辰": 95.0, "Wanna be with you\u0001TizzyT/万妮达Vinida Weng": 95.0, "输入法打可爱按第五\u0001陈令韬": 100.0, "Say goodbye\u0001Nxmad诺曼德": 100.0, "Tell Me You Love Me\u0001VEEZiE李魏西": 10.0, "我听见雨的呼吸\u0001YKEY": 30.0, "Julie\u0001THOME": 100.0, "1 AM\u0001THOME": 100.0, "If Only...\u0001ØZI": 95.0, "直到我\u0001青井": 100.0, "trust me\u0001sunkis 宋秉勤": 100.0, "抬头\u0001ZERONE/焦阿琳/康熙": 95.0, "真爱失踪庆典\u0001火鸡": 85.0, "和你的对话我不想排练\u0001buckit 陈楒潼": 100.0, "小城\u0001火鸡": 100.0, "雨\u0001Matt吕彦良": 100.0, "夏夜晴朗的晚上\u0001Matt吕彦良": 100.0, "飞\u0001Matt吕彦良": 100.0, "小心温差\u0001Matt吕彦良": 100.0, "梨涡\u0001Milie": 100.0, "没理由怪你\u0001赵珂": 95.0, "圈养玫瑰\u0001暴躁的兔子": 100.0, "Hey Baby Abr\u0001那奇沃夫": 100.0, "结疤（Prod. JpBeatz)\u0001RICHNOMADIC": 100.0, "飞飞\u0001功夫胖KUNGFU-PEN/KEY.L刘聪/THE-BETA": 100.0, "LuvisDrug\u0001CashTrippy/KKECHO": 100.0, "遇见我算是你背时\u0001太帅了花/Copy/徐浩城": 70.0, "绫波丽\u0001Toryondacloud": 100.0, "想转阴\u0001江皓南": 95.0, "不亏不欠\u0001Aaron Young": 75.0, "草原上的姑娘\u0001曲甲/YOUNG13DBABY": 70.0, "格桑花\u0001曲甲/wweimm微米": 90.0, "Without U\u0001曲甲": 95.0, "for ya（男声版）\u0001曲甲": 95.0, "加了你的微信你不理我\u0001曲甲": 95.0, "给时间一点时间\u0001曲甲": 95.0, "珍宝\u0001Dobi": 20.0, "无人提起\u0001制造热搜/果妹/Dobi": 75.0, "雨靴\u0001Dobi": 90.0, "我宝贝\u0001Dobi": 90.0, "炊烟\u0001队长/Dobi": 100.0, "桃花劫\u0001SSr/Dobi/饺子/ljz329": 100.0, "Truthfully\u0001A1 TRIP/Dobi": 100.0, "算主角\u0001陈柯霓（CHENge）/Dobi": 90.0, "今晚的星星也很亮\u0001Lucdm/Ulena": 90.0, "那一种\u0001Lukie.Y": 80.0, "竹篮打水\u0001Lukie.Y": 95.0, "说好的爱呢\u0001杜宣达": 95.0, "受罪（So sick）\u0001杨继森7up": 90.0, "藏式情歌\u0001才昂仁增": 100.0, "侠盗猎爱手\u0001Oliver Jiang/NoLabelCrew": 100.0, "小韫\u0001Steven": 65.0, "末日\u0001王子明": 95.0, "Waiting for Love\u0001黄恺": 100.0, "中间人\u0001Ice Paper": 100.0, "楼顶\u0001Ice Paper/Lil Howcy": 100.0, "漂流\u0001NaCho": 65.0, "颜如玉\u0001李大奔BENZO": 100.0, "夏日桑格利亚\u0001Yaoanzhu/Taisheng Music": 85.0, "不在乎\u0001YKEY": 65.0, "你不应该离开我（不插电版）\u0001YKEY": 80.0, "怎么会\u0001YKEY": 90.0, "00:01\u0001YKEY": 95.0, "抑郁\u0001YKEY": 100.0, "万古药\u0001CashTrippy": 100.0, "喜头悲尾\u0001niney/恒星": 95.0, "奢侈品\u0001BOBBYNOPEACE": 100.0, "泪桥\u0001火鸡": 100.0, "乐透 Lötto\u0001yilun!": 90.0, "我的阁楼\u0001Brian Cheng": 95.0, "無视 Ft.JinJiBeWater隼\u0001BOBBYNOPEACE/JinJiBeWater_隼": 100.0, "不想听你哭\u0001荨麻疹": 75.0, "3000\u0001Mosedontbesilly/Top Barry/INDEcompany": 100.0, "温热蝙蝠日记（钢琴版）\u0001柳戈": 75.0, "刀子嘴豆腐心\u0001ZERONE/Top Barry": 95.0, "___(Prod.AIRAVATA)\u0001SASIOVERLXRD": 100.0, "人马(Prod.TrezBOIGrout)\u0001SASIOVERLXRD": 100.0, "玛奇玛 (Prod.muto)\u0001SASIOVERLXRD": 100.0, "偷心\u0001SASIOVERLXRD/连麻Swimming": 100.0, "真心话就是大冒险 (Ft.河北Ye)\u0001张方钊/河北吴孟达": 100.0, "真心话就是大冒险\u0001张方钊": 100.0, "我像一个傻瓜（Frowned blueface）\u0001河北吴孟达/张方钊": 100.0, "龙卷风\u0001张方钊/河北吴孟达/WASTED CLUB": 100.0, "计划里\u0001王子明/WYAN王毓千": 100.0, "如果我们当时一起会怎么样\u0001丁世光": 100.0, "月食(The Weeping Woman)\u0001丁世光": 100.0, "瘦子\u0001丁世光": 100.0, "天台爱\u0001Yaoanzhu/GNO": 95.0, "仲夏之夜你从星空奔向我的眼睛（Prod.Pink)\u0001Yaoanzhu/Ranhot": 75.0, "忧乐美 (Feat.JinJiBeWater隼)\u0001Yaoanzhu/JinJiBeWater_隼": 90.0, "Hola señorita (Prod.by SH)\u0001Yaoanzhu/xxxmiracle": 90.0, "养猪\u0001Yaoanzhu": 50.0, "雪梨花开\u0001A1 TRIP/Kevin罗凯文/Yaoanzhu": 65.0, "小地方大梦想 (Live)\u0001罗言/JinJiBeWater_隼": 100.0, "如果我只是张焱 谁会爱我真切\u0001三火flame": 80.0, "白桃花\u0001三火flame": 90.0, "海蚀崖\u0001沧桑Cang333": 100.0, "晚自修后\u0001沧桑Cang333/Kevin罗凯文": 85.0, "被你骗 和你吻\u0001三火flame/沧桑Cang333": 100.0, "别再找我的麻烦\u0001YKEY/梁硕 SHEK": 65.0, "Be alone\u0001姚御正Zed": 85.0, "最近 也不是最近\u0001沧桑Cang333/三火flame": 100.0, "Marry\u0001Top Barry/INDEcompany": 100.0, "为什么还不来\u0001BlackC": 90.0, "爱你但说不出口\u0001Karencici": 100.0, "玫瑰的花季\u0001胥睿": 80.0, "面具ARIA\u00011CEKary艾斯凯瑞/Tlatre特雷西": 95.0, "处处遗憾\u0001颜人中": 100.0, "有可能的夜晚\u0001颜人中": 100.0, "很需要\u0001颜人中": 100.0, "孤单心事\u0001颜人中": 100.0, "下一个天亮\u0001颜人中": 100.0, "某年某月某天\u0001颜人中": 100.0, "My love\u0001颜人中": 100.0, "祝你爱我到天荒地老\u0001颜人中/VaVa毛衍七": 100.0, "你想要的\u0001颜人中": 100.0, "夏夜最后的烟火\u0001颜人中": 100.0, "有些\u0001颜人中": 100.0, "我只能离开\u0001颜人中": 100.0, "晚安\u0001颜人中": 100.0, "嗜好\u0001颜人中": 100.0, "刻在心底的你\u0001虎皮蛋": 95.0, "淤泥pt.2\u0001虎皮蛋": 95.0, "PUA\u0001虎皮蛋/沧桑Cang333/Starling8": 95.0, "轻描淡写\u0001虎皮蛋/Choco/DRODUMANA": 100.0, "细嚼慢咽\u0001虎皮蛋/曲甲/沧桑Cang333": 100.0, "唯一\u0001有三/TizzyT": 100.0, "沦陷\u0001贾格JuggShots": 100.0, "胆小鬼（Shy Girl）\u0001KEST": 95.0, "不断Part2（h3R3 remix）\u0001h3R3": 95.0, "发火\u0001余佳运": 95.0, "圣尼古拉斯的雪天\u0001刘思鉴": 95.0, "梦话\u0001王子为": 100.0, "草履虫\u0001大D(DLyn)": 75.0, "三心二意\u0001刘思鉴": 95.0, "我的爱没前奏\u0001罗森涛": 100.0, "值得\u0001温政贤": 95.0, "曈\u0001刘思鉴": 95.0, "龙卷风摧毁停车场\u0001刘思鉴": 90.0, "死疙瘩Pt.2\u0001绵阳STAR/康熙": 100.0, "你幸福了那我呢\u0001绵阳STAR/柴行敏": 100.0, "小小宇\u0001那奇沃夫/yihuik苡慧": 95.0, "雨季秘密\u0001Show K": 20.0, "无一幸免\u0001高旭": 95.0, "冻结的诺言\u0001高旭": 100.0, "普鲁斯特效应\u0001高旭": 100.0, "不做你的朋友\u0001高旭": 100.0, "公主偏头痛\u0001王子明": 90.0, "清醒梦\u0001高旭/AnsrJ": 90.0, "慢冷\u0001WiFi歪歪/Mikey-18": 100.0, "你抱着我掉眼泪\u0001极品贵公子/1CEKary艾斯凯瑞": 100.0, "迷失的黑夜\u0001吴炳文/sea蕊": 100.0, "失约海2.0\u0001h3R3/吴炳文": 100.0, "独行侠+爱如潮水（remix）\u0001sea蕊/吴炳文": 100.0, "心动\u0001吴炳文": 90.0, "夜色滚烫\u0001叶明净": 95.0, "雨下一整夜\u0001ICE杨长青": 95.0, "都市霓虹\u0001SFNT/TizzyT/有三/HEAT J/Crazy C": 100.0, "天亮就要走\u0001THE-BETA/功夫胖KUNGFU-PEN/陈一豪Clear/Kimmick/INDEcompany": 100.0, "千禧年圣诞最后一夜\u0001Vansdaddy": 95.0, "暴雨\u0001董唧唧": 100.0, "人为财死 鸟为食亡\u0001mac ova seas": 100.0, "丘比特\u0001mac ova seas": 100.0, "My Back\u0001mac ova seas": 100.0, "LET ME LUV U\u0001mac ova seas/付思遥": 100.0, "华语流行金曲2024\u0001Vansdaddy/黄格雷": 100.0, "讴歌\u0001Vansdaddy": 100.0, "我最喜欢冷天气\u0001DeeZoo": 100.0, "文城\u0001Vansdaddy/mac ova seas": 100.0, "寂寞寂寞不好\u0001曹格": 100.0, "Puerto Rico\u0001ZAVIS": 95.0, "Forget it （feat. Mac Ova Seas）\u0001SETI/mac ova seas": 100.0, "昨夜风今宵月\u0001庄淇玟(29#)": 100.0, "杨过\u0001Vinz-T": 100.0, "Know My Name\u0001Vinz-T/MacDiego迪椰果": 100.0, "逃·下部\u0001宫阁": 80.0, "天黑座\u0001余佳运": 95.0, "不对等天体\u0001余佳运": 100.0, "我的问题\u0001余佳运": 100.0, "距离\u0001余佳运": 100.0, "天天\u0001余佳运": 100.0, "最好的都给你\u0001余佳运": 100.0, "再一起\u0001余佳运": 100.0, "我想\u0001余佳运": 100.0, "九月底\u0001余佳运": 100.0, "和你\u0001余佳运": 100.0, "暗流\u0001石凯/万妮达Vinida Weng": 100.0, "解药\u0001YangYang": 25.0, "裂缝\u0001刘兆宇/YangYang": 60.0, "错觉\u0001YangYang": 70.0, "Loft\u0001YangYang": 90.0, "透明轨迹\u0001YangYang": 90.0, "我转身时最爱你\u0001YangYang": 95.0, "关机又关机\u0001YangYang": 100.0, "哎呦喂\u0001YangYang": 100.0, "小说\u0001Aioz": 60.0, "Darling\u0001Aioz": 75.0, "祝她越来越好\u0001Aioz": 85.0, "10.21\u0001Aioz": 85.0, "渐渐忘记\u0001Aioz/江楠": 85.0, "害怕失去你\u0001Aioz/YangYang": 90.0, "怎么交代\u0001Aioz/YangYang": 90.0, "双鱼座&\u0001Aioz": 95.0, "脏鸽子\u0001Aioz/Kevin罗凯文": 95.0, "杰尼龟\u0001Aioz": 95.0, "雨越下越难听\u0001Aioz": 95.0, "泪汪汪\u0001YangYang/Aioz": 100.0, "是想你的声音啊2024\u0001制造热搜/果妹/江偌绮（傲七爷）/Aioz": 100.0, "22秒\u0001Aioz": 100.0, "COCO\u0001Aioz/Young 7": 100.0, "痛快\u0001Aioz/董唧唧": 100.0, "算了吧\u0001Aioz/张天枢/刘思达": 100.0, "飞鸟和鱼\u0001Aioz/Dobi": 95.0, "summer\u0001keshi": 100.0, "2 soon\u0001keshi": 100.0, "WANTCHU\u0001keshi": 100.0, "Jasmine\u0001蔡徐坤": 100.0, "爱上你算我贱\u0001周汤豪": 90.0, "其实不难\u0001郑润泽": 100.0, "白板\u0001郑润泽": 100.0, "城外\u0001郑润泽": 100.0, "不见不离开\u0001郑润泽/队长": 100.0, "平行线\u0001郑润泽": 100.0, "你\u0001郑润泽": 100.0, "绽放\u0001郑润泽": 100.0, "小胡同\u0001郑润泽": 100.0, "瞬\u0001郑润泽": 100.0, "雨天\u0001郑润泽": 100.0, "夕阳落\u0001BlackTheDevil": 100.0, "填满\u0001余佳运": 95.0, "蓝月亮\u0001BlackTheDevil/K.Zoom钟麒": 85.0, "二十岁的站台\u0001罗言": 100.0, "烟花的台词\u0001罗言": 100.0, "Hello（爱是怪兽）\u0001罗言": 100.0, "Don't worry about me\u0001罗言": 100.0, "我的世界一直下雨\u0001罗言": 100.0, "洛希极限\u0001罗言": 100.0, "小白\u0001郑润泽/罗言": 100.0, "该死的泪\u0001罗言": 100.0, "一半晚安\u0001罗言": 100.0, "后视镜\u0001罗言": 100.0, "红\u0001罗言": 100.0, "魔咒\u0001TINY7": 100.0, "天蝎座pt2\u0001罗言": 95.0, "白色月季\u0001李佳隆/等一下就回家": 100.0, "极乐鸟\u00018bite": 90.0, "世界末日\u0001KANNA BUSH/李佳隆": 95.0, "空白\u0001Pank/罗凯元": 100.0, "别说\u0001KIV": 90.0, "有雨有雨\u0001罗湘骏eiteen": 85.0, "圣诞雪\u0001罗湘骏eiteen": 100.0, "心结\u0001罗湘骏eiteen": 95.0, "海盗和美人鱼\u0001白静晨": 100.0, "左转灯 (1000 Times +1)\u0001派伟俊/mac ova seas": 100.0, "凭什么爱我\u0001TINY7": 100.0, "雨水节拍\u0001ksovii": 90.0, "到时说爱我\u0001step.jad依加": 100.0, "别对我说爱 （pt.2）\u0001Lucdm/Louis 1520": 90.0, "illusion\u0001Louis 1520": 85.0, "BLACKBIRRRD\u0001GALI": 100.0, "KNIFE LUV\u0001CranetheBlue/林姿辰": 85.0, "冬\u0001DRODUMANA/Tayii": 95.0, "底牌\u0001Max李玄/邹沛沛": 100.0, "关于思念\u0001Max李玄": 100.0, "明知故犯\u0001Max李玄": 100.0, "落花\u0001刘思鉴": 95.0, "熊熊烈火\u0001张方钊/刘思鉴": 95.0, "蚂蚁\u0001刘思鉴": 95.0, "昼夜船\u0001刘思鉴": 95.0, "锚\u0001刘思鉴": 100.0, "星河水手\u0001刘思鉴": 100.0, "爱也不爱\u0001刘思鉴": 100.0, "说\u0001刘思鉴/孙盛希": 100.0, "天空天空\u0001刘思鉴": 100.0, "天使\u0001刘思鉴": 100.0, "耻辱柱\u0001刘思鉴": 100.0, "茶花开了\u0001加木": 100.0, "Crush on (Acoustic version)\u0001李浩玮": 85.0, "胎记\u0001刘思鉴": 100.0, "Track Mode\u0001Lil Asian": 80.0, "轮廓\u0001邓裕兴XDar": 85.0, "跟悲伤结了帐\u0001Gareth.T/揽佬SKAI ISYOURGOD": 100.0, "早到的u\u0001Gareth.T": 100.0, "遇上你之前的我\u0001Gareth.T": 100.0, "去北极忘记你\u0001Gareth.T": 100.0, "颜色\u0001Gareth.T": 100.0, "Wet\u0001ayin印/SASIOVERLXRD": 100.0, "其实我会痛\u0001TINY7": 100.0, "favorite\u0001ØZI": 90.0, "彩虹\u0001刘思鉴": 90.0, "单程票\u0001派伟俊": 100.0, "玻璃\u0001Gareth.T": 100.0, "留不住你\u0001ayin印": 100.0, "乡下的老鼠\u0001罗言": 100.0, "Stay With Me Tonight\u0001Nxmad诺曼德/RICOTSOHOT": 95.0, "车窗爱 （Wind Luv.）\u0001Oce For张曦": 90.0, "客客气气 COURTESY\u0001鹤 The Crane": 100.0, "小行星（B612）\u0001Max李玄": 95.0, "你在哪？\u0001elong/Lil Morty": 90.0, "全世界失眠\u0001刘思鉴/沙一汀EL": 100.0, "画殇\u0001刘思鉴": 95.0, "时间零\u0001刘思鉴": 100.0, "无足鸟\u0001ZEBIII/口": 85.0, "坐上北上的列车\u0001方适": 100.0, "这个我爱你没救（Gnasche）\u0001Max李玄": 100.0, "回到你身边 (不插电)\u0001h3R3": 100.0, "有我呢\u0001郭一凡": 100.0, "ON调\u0001吉他张/TOYOKI": 100.0, "悄悄话\u0001刘思鉴/后弦": 100.0, "雪化作泪滴 (Old Tape)\u0001Cheeze/Trazzy/雾明": 100.0, "很怪很怪\u0001周言赫": 100.0, "否极泰来\u0001FAMAS/泰格西": 100.0, "垃圾桶\u0001袁一琦": 100.0, "Baller\u0001Hidoyard": 100.0, "中国热\u0001UDG Records/Hidoyard": 100.0, "莲花\u0001Hidoyard": 100.0, "终于等到花开\u0001Hidoyard": 100.0, "星星\u0001Hidoyard": 100.0, "跪下\u0001江辰": 100.0, "锈 (我们两个都拉过勾)\u0001江辰": 100.0, "伞\u0001江辰": 100.0, "成全\u0001江辰": 100.0, "示弱\u0001Viima/redwhite": 90.0, "软肋\u0001Viima": 95.0};
/* 网易云榜单位次：歌名\u0001歌手 -> [新歌榜, 飙升榜, 热歌榜]，0 = 未上榜 */
const SONG_CHART = {"成全\u0001江辰":[1,0,5],"伞\u0001江辰":[0,18,2],"99\u0001TizzyT":[0,0,9],"红\u0001罗言":[0,0,20],"左转灯 (1000 Times +1)\u0001派伟俊/mac ova seas":[0,0,21],"明知故犯\u0001Max李玄":[0,0,33],"嗜好\u0001颜人中":[0,0,34],"颜色\u0001Gareth.T":[0,0,37],"晚安\u0001颜人中":[0,0,39],"锈 (我们两个都拉过勾)\u0001江辰":[0,0,40],"我只能离开\u0001颜人中":[0,0,43],"雨爱\u0001杨丞琳":[0,0,48],"幻听\u0001许嵩":[0,0,52],"有我呢\u0001郭一凡":[0,0,59],"有些\u0001颜人中":[0,0,62],"夏夜最后的烟火\u0001颜人中":[0,0,68],"小胡同\u0001郑润泽":[0,0,71],"沦陷\u0001贾格JuggShots":[0,0,73],"去北极忘记你\u0001Gareth.T":[0,0,78],"你\u0001郑润泽":[0,0,84],"玻璃\u0001Gareth.T":[0,0,94],"Marry\u0001Top Barry/INDEcompany":[0,0,105],"和你\u0001余佳运":[0,0,114],"绽放\u0001郑润泽":[0,0,135],"寂寞寂寞不好\u0001曹格":[0,0,137],"才二十三\u0001方大同":[0,0,140],"Leave Me Alone（寂寞作伴）\u0001TC":[0,0,141],"阳光下的星星\u0001金海心":[0,0,142],"Lost \u0001满舒克/Jony J":[0,0,145],"算了吧\u0001Aioz/张天枢/刘思达":[0,0,160],"讴歌\u0001Vansdaddy":[0,0,161],"遇上你之前的我\u0001Gareth.T":[0,0,167],"雪化作泪滴 (Old Tape)\u0001Cheeze/Trazzy/雾明":[0,0,169],"My love\u0001颜人中":[0,0,183]};
const SONG_PY = {"Susan 说\u0001陶喆": "S|susan  shuo", "普通女孩\u0001沙一汀EL": "P|pu tong nv hai", "所以你睡了没\u0001沙一汀EL": "S|suo yi ni shui le mei", "阳光下的星星\u0001金海心": "Y|yang guang xia de xing xing", "陪着你走\u0001Gibb-Z黄泽/ICE杨长青": "P|pei zhe ni zou", "形容\u0001沈以诚": "X|xing rong", "坦白\u0001KnowKnow": "T|tan bai", "慢慢喜欢你\u0001莫文蔚": "M|man man xi huan ni", "想你就写信\u0001杜宣达": "X|xiang ni jiu xie xin", "你的目光 (The Way You Felt)\u0001Alec Benjamin": "N|ni de mu guang  (the way you felt)", "情感问题\u0001是的麦克雷": "Q|qing gan wen ti", "请和这样的我恋爱吧\u0001王澳楠EVE": "Q|qing he zhe yang de wo lian ai ba", "医生\u0001UDG Records/Yoyi": "Y|yi sheng", "我们能不能不分手\u0001花儿乐队": "W|wo men neng bu neng bu fen shou", "大城小爱(Live)\u0001王力宏": "D|da cheng xiao ai (live)", "心跳\u0001en（王翊恩）": "X|xin tiao", "再见\u0001张震岳": "Z|zai jian", "爱我别走\u0001张震岳": "A|ai wo bie zou", "路口\u0001张震岳": "L|lu kou", "小宇\u0001张震岳": "X|xiao yu", "思念是一种病\u0001张震岳/蔡健雅": "S|si nian shi yi zhong bing", "才二十三\u0001方大同": "C|cai er shi san", "月亮代表谁的心\u0001陶喆": "Y|yue liang dai biao shei de xin", "Angel\u0001陶喆": "A|angel", "寂寞的季节\u0001陶喆": "J|ji mo de ji jie", "不如不见面\u0001梁淞Tsong/鬼鬼_非凡Gus": "B|bu ru bu jian mian", "迷途羔羊\u0001张震岳": "M|mi tu gao yang", "阿姆斯特丹\u0001马思唯/KnowKnow/Higher Brothers": "A|a mu si te dan", "Coco Elva Tia\u0001马思唯/JZlee": "C|coco elva tia", "爱不单行\u0001火鸡": "A|ai bu dan xing", "第57次取消发送\u0001菲菲公主（陆绮菲）": "D|di 57 ci qu xiao fa song", "一万次悲伤\u0001逃跑计划": "Y|yi wan ci bei shang", "一直很安静\u0001呆呆破": "Y|yi zhi hen an jing", "雨爱\u0001杨丞琳": "Y|yu ai", "珍珠\u0001NIAN424/Ty.": "Z|zhen zhu", "从此以后\u0001虎皮蛋": "C|cong ci yi hou", "Leave Me Alone（寂寞作伴）\u0001TC": "L|leave me alone（ ji mo zuo ban ）", "WMXGHZYSQN\u0001菲道尔": "W|wmxghzysqn", "新鸳鸯蝴蝶梦\u0001黄安": "X|xin yuan yang hu die meng", "我们俩\u0001郭顶": "W|wo men lia", "只你\u0001颜人中": "Z|zhi ni", "再次爱上你\u0001金润吉": "Z|zai ci ai shang ni", "COCO\u0001侃迪kandi": "C|coco", "幻听\u0001许嵩": "H|huan ting", "红豆\u0001方大同": "H|hong dou", "拜托拜托\u0001王澳楠EVE": "B|bai tuo bai tuo", "Jessiya\u0001KUAN": "J|jessiya", "甜甜圈\u0001kkluv": "T|tian tian quan", "南风\u0001CashTrippy": "N|nan feng", "公路商店（issue）\u0001沧桑Cang333/Vital马睿骋": "G|gong lu shang dian （issue）", "情话\u0001余佳运": "Q|qing hua", "99%\u0001侯东Holdon": "#|99%", "漩涡\u0001野生三十": "X|xuan wo", "收藏\u0001呆呆破": "S|shou cang", "shut up\u0001bi8bo": "S|shut up", "Lost \u0001满舒克/Jony J": "L|lost ", "巴陵戏\u0001Y.Z.H于哲浩/李晨曦Chrisulous": "B|ba ling xi", "告白\u0001李大奔BENZO": "G|gao bai", "戒断反应\u0001Kc": "J|jie duan fan ying", "霓虹旅店\u0001Kc": "N|ni hong lv dian", "洗剪吹\u0001张方钊/罗福兴/水皮波/河北吴孟达": "X|xi jian chui", "霓虹甜心\u0001马赛克": "N|ni hong tian xin", "那栋楼\u0001齐晨": "N|na dong lou", "敏感 (LH x Z.TAO)\u0001鹿晗/黄子韬": "M|min gan  (lh x z.tao)", "想自由\u0001王安宇": "X|xiang zi you", "几分之几\u0001en（王翊恩）": "J|ji fen zhi ji", "你不知道的事\u0001en（王翊恩）": "N|ni bu zhi dao de shi", "情歌\u0001en（王翊恩）": "Q|qing ge", "同花顺\u0001en（王翊恩）": "T|tong hua shun", "HK NIGHT\u0001Lil Asian": "H|hk night", "下雨天的每一晚\u0001江源东": "X|xia yu tian de mei yi wan", "依赖\u0001安洛贤/MIKO": "Y|yi lai", "坏杀手\u0001探长": "H|huai sha shou", "猜\u0001二硕": "C|cai", "输情歌\u0001J. Sheon": "S|shu qing ge", "Layla蕾拉\u0001张杰": "L|layla lei la", "NUNA\u0001队长": "N|nuna", "半情歌\u0001step.jad依加": "B|ban qing ge", "赶路的蝴蝶\u0001step.jad依加/李佳隆": "G|gan lu de hu die", "我要你别离开\u0001h3R3": "W|wo yao ni bie li kai", "有，没有\u0001h3R3/丁肆Dicey": "Y|you ， mei you", "南屏晚钟 (Remastered)\u0001蔡琴": "N|nan ping wan zhong  (remastered)", "亲密爱人\u0001王若琳": "Q|qin mi ai ren", "R.\u0001李子豪(HtFR)/大喜": "R|r.", "爱丫爱丫\u0001张国政": "A|ai ya ai ya", "背对背 (feat. scarletchoir)\u0001User116/scarletchoir": "B|bei dui bei  (feat. scarletchoir)", "H.\u0001李子豪(HtFR)": "H|h.", "第三人称\u0001hush！": "D|di san ren cheng", "0932\u0001陈小春": "#|0932", "思念病\u0001step.jad依加": "S|si nian bing", "从今以后\u0001Gen Neo": "C|cong jin yi hou", "怪天气\u0001YELLOW黄宣/9m88": "G|guai tian qi", "小小虫\u0001方大同": "X|xiao xiao chong", "年轮\u0001谟西Mercy": "N|nian lun", "夜访吸血鬼\u0001谟西Mercy/P-Kid/邓典果DDG": "Y|ye fang xi xue gui", "温热蝙蝠日记Acoustic\u0001柳戈": "W|wen re bian fu ri ji acoustic", "他一定比我好\u0001Gordon Flanders": "T|ta yi ding bi wo hao", "抢先\u0001桃德李Todd Li": "Q|qiang xian", "太久\u0001刘思鉴/桃德李Todd Li": "T|tai jiu", "八都坊\u0001Cheeze/REDBOI": "B|ba dou fang", "小雨预告\u0001张洢豪": "X|xiao yu yu gao", "在你身边就失去超能力\u0001刘思鉴": "Z|zai ni shen bian jiu shi qu chao neng li", "我知道（IKNOW）\u0001李学仕/Alvin艾尔文/Sapling/CashMoon/聚星未来": "W|wo zhi dao （iknow）", "挚友\u0001周兴哲": "Z|zhi you", "你，好不好？\u0001周兴哲": "N|ni ， hao bu hao ？", "怎么了\u0001周兴哲": "Z|zen me le", "飞船失事\u0001TizzyT": "F|fei chuan shi shi", "噩梦\u0001TizzyT": "E|e meng", "冷战\u0001TizzyT/万妮达Vinida Weng": "L|leng zhan", "99\u0001TizzyT": "#|99", "有种EMO版\u0001江辰": "Y|you zhong emo ban", "Wanna be with you\u0001TizzyT/万妮达Vinida Weng": "W|wanna be with you", "输入法打可爱按第五\u0001陈令韬": "S|shu ru fa da ke ai an di wu", "Say goodbye\u0001Nxmad诺曼德": "S|say goodbye", "Tell Me You Love Me\u0001VEEZiE李魏西": "T|tell me you love me", "我听见雨的呼吸\u0001YKEY": "W|wo ting jian yu de hu xi", "Julie\u0001THOME": "J|julie", "1 AM\u0001THOME": "#|1 am", "If Only...\u0001ØZI": "I|if only...", "直到我\u0001青井": "Z|zhi dao wo", "trust me\u0001sunkis 宋秉勤": "T|trust me", "抬头\u0001ZERONE/焦阿琳/康熙": "T|tai tou", "真爱失踪庆典\u0001火鸡": "Z|zhen ai shi zong qing dian", "和你的对话我不想排练\u0001buckit 陈楒潼": "H|he ni de dui hua wo bu xiang pai lian", "小城\u0001火鸡": "X|xiao cheng", "雨\u0001Matt吕彦良": "Y|yu", "夏夜晴朗的晚上\u0001Matt吕彦良": "X|xia ye qing lang de wan shang", "飞\u0001Matt吕彦良": "F|fei", "小心温差\u0001Matt吕彦良": "X|xiao xin wen cha", "梨涡\u0001Milie": "L|li wo", "没理由怪你\u0001赵珂": "M|mei li you guai ni", "圈养玫瑰\u0001暴躁的兔子": "Q|quan yang mei gui", "Hey Baby Abr\u0001那奇沃夫": "H|hey baby abr", "结疤（Prod. JpBeatz)\u0001RICHNOMADIC": "J|jie ba （prod. jpbeatz)", "飞飞\u0001功夫胖KUNGFU-PEN/KEY.L刘聪/THE-BETA": "F|fei fei", "LuvisDrug\u0001CashTrippy/KKECHO": "L|luvisdrug", "遇见我算是你背时\u0001太帅了花/Copy/徐浩城": "Y|yu jian wo suan shi ni bei shi", "绫波丽\u0001Toryondacloud": "L|ling bo li", "想转阴\u0001江皓南": "X|xiang zhuan yin", "不亏不欠\u0001Aaron Young": "B|bu kui bu qian", "草原上的姑娘\u0001曲甲/YOUNG13DBABY": "C|cao yuan shang de gu niang", "格桑花\u0001曲甲/wweimm微米": "G|ge sang hua", "Without U\u0001曲甲": "W|without u", "for ya（男声版）\u0001曲甲": "F|for ya（ nan sheng ban ）", "加了你的微信你不理我\u0001曲甲": "J|jia le ni de wei xin ni bu li wo", "给时间一点时间\u0001曲甲": "G|gei shi jian yi dian shi jian", "珍宝\u0001Dobi": "Z|zhen bao", "无人提起\u0001制造热搜/果妹/Dobi": "W|wu ren ti qi", "雨靴\u0001Dobi": "Y|yu xue", "我宝贝\u0001Dobi": "W|wo bao bei", "炊烟\u0001队长/Dobi": "C|chui yan", "桃花劫\u0001SSr/Dobi/饺子/ljz329": "T|tao hua jie", "Truthfully\u0001A1 TRIP/Dobi": "T|truthfully", "算主角\u0001陈柯霓（CHENge）/Dobi": "S|suan zhu jue", "今晚的星星也很亮\u0001Lucdm/Ulena": "J|jin wan de xing xing ye hen liang", "那一种\u0001Lukie.Y": "N|na yi zhong", "竹篮打水\u0001Lukie.Y": "Z|zhu lan da shui", "说好的爱呢\u0001杜宣达": "S|shuo hao de ai ne", "受罪（So sick）\u0001杨继森7up": "S|shou zui （so sick）", "藏式情歌\u0001才昂仁增": "C|cang shi qing ge", "侠盗猎爱手\u0001Oliver Jiang/NoLabelCrew": "X|xia dao lie ai shou", "小韫\u0001Steven": "X|xiao yun", "末日\u0001王子明": "M|mo ri", "Waiting for Love\u0001黄恺": "W|waiting for love", "中间人\u0001Ice Paper": "Z|zhong jian ren", "楼顶\u0001Ice Paper/Lil Howcy": "L|lou ding", "漂流\u0001NaCho": "P|piao liu", "颜如玉\u0001李大奔BENZO": "Y|yan ru yu", "夏日桑格利亚\u0001Yaoanzhu/Taisheng Music": "X|xia ri sang ge li ya", "不在乎\u0001YKEY": "B|bu zai hu", "你不应该离开我（不插电版）\u0001YKEY": "N|ni bu ying gai li kai wo （ bu cha dian ban ）", "怎么会\u0001YKEY": "Z|zen me hui", "00:01\u0001YKEY": "#|00:01", "抑郁\u0001YKEY": "Y|yi yu", "万古药\u0001CashTrippy": "W|wan gu yao", "喜头悲尾\u0001niney/恒星": "X|xi tou bei wei", "奢侈品\u0001BOBBYNOPEACE": "S|she chi pin", "泪桥\u0001火鸡": "L|lei qiao", "乐透 Lötto\u0001yilun!": "L|le tou  lötto", "我的阁楼\u0001Brian Cheng": "W|wo de ge lou", "無视 Ft.JinJiBeWater隼\u0001BOBBYNOPEACE/JinJiBeWater_隼": "W|wu shi  ft.jinjibewater sun", "不想听你哭\u0001荨麻疹": "B|bu xiang ting ni ku", "3000\u0001Mosedontbesilly/Top Barry/INDEcompany": "#|3000", "温热蝙蝠日记（钢琴版）\u0001柳戈": "W|wen re bian fu ri ji （ gang qin ban ）", "刀子嘴豆腐心\u0001ZERONE/Top Barry": "D|dao zi zui dou fu xin", "___(Prod.AIRAVATA)\u0001SASIOVERLXRD": "#|___(prod.airavata)", "人马(Prod.TrezBOIGrout)\u0001SASIOVERLXRD": "R|ren ma (prod.trezboigrout)", "玛奇玛 (Prod.muto)\u0001SASIOVERLXRD": "M|ma qi ma  (prod.muto)", "偷心\u0001SASIOVERLXRD/连麻Swimming": "T|tou xin", "真心话就是大冒险 (Ft.河北Ye)\u0001张方钊/河北吴孟达": "Z|zhen xin hua jiu shi da mao xian  (ft. he bei ye)", "真心话就是大冒险\u0001张方钊": "Z|zhen xin hua jiu shi da mao xian", "我像一个傻瓜（Frowned blueface）\u0001河北吴孟达/张方钊": "W|wo xiang yi ge sha gua （frowned blueface）", "龙卷风\u0001张方钊/河北吴孟达/WASTED CLUB": "L|long juan feng", "计划里\u0001王子明/WYAN王毓千": "J|ji hua li", "如果我们当时一起会怎么样\u0001丁世光": "R|ru guo wo men dang shi yi qi hui zen me yang", "月食(The Weeping Woman)\u0001丁世光": "Y|yue shi (the weeping woman)", "瘦子\u0001丁世光": "S|shou zi", "天台爱\u0001Yaoanzhu/GNO": "T|tian tai ai", "仲夏之夜你从星空奔向我的眼睛（Prod.Pink)\u0001Yaoanzhu/Ranhot": "Z|zhong xia zhi ye ni cong xing kong ben xiang wo de yan jing （prod.pink)", "忧乐美 (Feat.JinJiBeWater隼)\u0001Yaoanzhu/JinJiBeWater_隼": "Y|you le mei  (feat.jinjibewater sun )", "Hola señorita (Prod.by SH)\u0001Yaoanzhu/xxxmiracle": "H|hola señorita (prod.by sh)", "养猪\u0001Yaoanzhu": "Y|yang zhu", "雪梨花开\u0001A1 TRIP/Kevin罗凯文/Yaoanzhu": "X|xue li hua kai", "小地方大梦想 (Live)\u0001罗言/JinJiBeWater_隼": "X|xiao di fang da meng xiang  (live)", "如果我只是张焱 谁会爱我真切\u0001三火flame": "R|ru guo wo zhi shi zhang yan   shui hui ai wo zhen qie", "白桃花\u0001三火flame": "B|bai tao hua", "海蚀崖\u0001沧桑Cang333": "H|hai shi ya", "晚自修后\u0001沧桑Cang333/Kevin罗凯文": "W|wan zi xiu hou", "被你骗 和你吻\u0001三火flame/沧桑Cang333": "B|bei ni pian   he ni wen", "别再找我的麻烦\u0001YKEY/梁硕 SHEK": "B|bie zai zhao wo de ma fan", "Be alone\u0001姚御正Zed": "B|be alone", "最近 也不是最近\u0001沧桑Cang333/三火flame": "Z|zui jin   ye bu shi zui jin", "Marry\u0001Top Barry/INDEcompany": "M|marry", "为什么还不来\u0001BlackC": "W|wei shen me hai bu lai", "爱你但说不出口\u0001Karencici": "A|ai ni dan shuo bu chu kou", "玫瑰的花季\u0001胥睿": "M|mei gui de hua ji", "面具ARIA\u00011CEKary艾斯凯瑞/Tlatre特雷西": "M|mian ju aria", "处处遗憾\u0001颜人中": "C|chu chu yi han", "有可能的夜晚\u0001颜人中": "Y|you ke neng de ye wan", "很需要\u0001颜人中": "H|hen xu yao", "孤单心事\u0001颜人中": "G|gu dan xin shi", "下一个天亮\u0001颜人中": "X|xia yi ge tian liang", "某年某月某天\u0001颜人中": "M|mou nian mou yue mou tian", "My love\u0001颜人中": "M|my love", "祝你爱我到天荒地老\u0001颜人中/VaVa毛衍七": "Z|zhu ni ai wo dao tian huang di lao", "你想要的\u0001颜人中": "N|ni xiang yao de", "夏夜最后的烟火\u0001颜人中": "X|xia ye zui hou de yan huo", "有些\u0001颜人中": "Y|you xie", "我只能离开\u0001颜人中": "W|wo zhi neng li kai", "晚安\u0001颜人中": "W|wan an", "嗜好\u0001颜人中": "S|shi hao", "刻在心底的你\u0001虎皮蛋": "K|ke zai xin di de ni", "淤泥pt.2\u0001虎皮蛋": "Y|yu ni pt.2", "PUA\u0001虎皮蛋/沧桑Cang333/Starling8": "P|pua", "轻描淡写\u0001虎皮蛋/Choco/DRODUMANA": "Q|qing miao dan xie", "细嚼慢咽\u0001虎皮蛋/曲甲/沧桑Cang333": "X|xi jiao man yan", "唯一\u0001有三/TizzyT": "W|wei yi", "沦陷\u0001贾格JuggShots": "L|lun xian", "胆小鬼（Shy Girl）\u0001KEST": "D|dan xiao gui （shy girl）", "不断Part2（h3R3 remix）\u0001h3R3": "B|bu duan part2（h3r3 remix）", "发火\u0001余佳运": "F|fa huo", "圣尼古拉斯的雪天\u0001刘思鉴": "S|sheng ni gu la si de xue tian", "梦话\u0001王子为": "M|meng hua", "草履虫\u0001大D(DLyn)": "C|cao lv chong", "三心二意\u0001刘思鉴": "S|san xin er yi", "我的爱没前奏\u0001罗森涛": "W|wo de ai mei qian zou", "值得\u0001温政贤": "Z|zhi de", "曈\u0001刘思鉴": "T|tong", "龙卷风摧毁停车场\u0001刘思鉴": "L|long juan feng cui hui ting che chang", "死疙瘩Pt.2\u0001绵阳STAR/康熙": "S|si ge da pt.2", "你幸福了那我呢\u0001绵阳STAR/柴行敏": "N|ni xing fu le na wo ne", "小小宇\u0001那奇沃夫/yihuik苡慧": "X|xiao xiao yu", "雨季秘密\u0001Show K": "Y|yu ji mi mi", "无一幸免\u0001高旭": "W|wu yi xing mian", "冻结的诺言\u0001高旭": "D|dong jie de nuo yan", "普鲁斯特效应\u0001高旭": "P|pu lu si te xiao ying", "不做你的朋友\u0001高旭": "B|bu zuo ni de peng you", "公主偏头痛\u0001王子明": "G|gong zhu pian tou tong", "清醒梦\u0001高旭/AnsrJ": "Q|qing xing meng", "慢冷\u0001WiFi歪歪/Mikey-18": "M|man leng", "你抱着我掉眼泪\u0001极品贵公子/1CEKary艾斯凯瑞": "N|ni bao zhe wo diao yan lei", "迷失的黑夜\u0001吴炳文/sea蕊": "M|mi shi de hei ye", "失约海2.0\u0001h3R3/吴炳文": "S|shi yue hai 2.0", "独行侠+爱如潮水（remix）\u0001sea蕊/吴炳文": "D|du xing xia + ai ru chao shui （remix）", "心动\u0001吴炳文": "X|xin dong", "夜色滚烫\u0001叶明净": "Y|ye se gun tang", "雨下一整夜\u0001ICE杨长青": "Y|yu xia yi zheng ye", "都市霓虹\u0001SFNT/TizzyT/有三/HEAT J/Crazy C": "D|du shi ni hong", "天亮就要走\u0001THE-BETA/功夫胖KUNGFU-PEN/陈一豪Clear/Kimmick/INDEcompany": "T|tian liang jiu yao zou", "千禧年圣诞最后一夜\u0001Vansdaddy": "Q|qian xi nian sheng dan zui hou yi ye", "暴雨\u0001董唧唧": "B|bao yu", "人为财死 鸟为食亡\u0001mac ova seas": "R|ren wei cai si   niao wei shi wang", "丘比特\u0001mac ova seas": "Q|qiu bi te", "My Back\u0001mac ova seas": "M|my back", "LET ME LUV U\u0001mac ova seas/付思遥": "L|let me luv u", "华语流行金曲2024\u0001Vansdaddy/黄格雷": "H|hua yu liu xing jin qu 2024", "讴歌\u0001Vansdaddy": "O|ou ge", "我最喜欢冷天气\u0001DeeZoo": "W|wo zui xi huan leng tian qi", "文城\u0001Vansdaddy/mac ova seas": "W|wen cheng", "寂寞寂寞不好\u0001曹格": "J|ji mo ji mo bu hao", "Puerto Rico\u0001ZAVIS": "P|puerto rico", "Forget it （feat. Mac Ova Seas）\u0001SETI/mac ova seas": "F|forget it （feat. mac ova seas）", "昨夜风今宵月\u0001庄淇玟(29#)": "Z|zuo ye feng jin xiao yue", "杨过\u0001Vinz-T": "Y|yang guo", "Know My Name\u0001Vinz-T/MacDiego迪椰果": "K|know my name", "逃·下部\u0001宫阁": "T|tao · xia bu", "天黑座\u0001余佳运": "T|tian hei zuo", "不对等天体\u0001余佳运": "B|bu dui deng tian ti", "我的问题\u0001余佳运": "W|wo de wen ti", "距离\u0001余佳运": "J|ju li", "天天\u0001余佳运": "T|tian tian", "最好的都给你\u0001余佳运": "Z|zui hao de dou gei ni", "再一起\u0001余佳运": "Z|zai yi qi", "我想\u0001余佳运": "W|wo xiang", "九月底\u0001余佳运": "J|jiu yue di", "和你\u0001余佳运": "H|he ni", "暗流\u0001石凯/万妮达Vinida Weng": "A|an liu", "解药\u0001YangYang": "J|jie yao", "裂缝\u0001刘兆宇/YangYang": "L|lie feng", "错觉\u0001YangYang": "C|cuo jue", "Loft\u0001YangYang": "L|loft", "透明轨迹\u0001YangYang": "T|tou ming gui ji", "我转身时最爱你\u0001YangYang": "W|wo zhuan shen shi zui ai ni", "关机又关机\u0001YangYang": "G|guan ji you guan ji", "哎呦喂\u0001YangYang": "A|ai you wei", "小说\u0001Aioz": "X|xiao shuo", "Darling\u0001Aioz": "D|darling", "祝她越来越好\u0001Aioz": "Z|zhu ta yue lai yue hao", "10.21\u0001Aioz": "#|10.21", "渐渐忘记\u0001Aioz/江楠": "J|jian jian wang ji", "害怕失去你\u0001Aioz/YangYang": "H|hai pa shi qu ni", "怎么交代\u0001Aioz/YangYang": "Z|zen me jiao dai", "双鱼座&\u0001Aioz": "S|shuang yu zuo &", "脏鸽子\u0001Aioz/Kevin罗凯文": "Z|zang ge zi", "杰尼龟\u0001Aioz": "J|jie ni gui", "雨越下越难听\u0001Aioz": "Y|yu yue xia yue nan ting", "泪汪汪\u0001YangYang/Aioz": "L|lei wang wang", "是想你的声音啊2024\u0001制造热搜/果妹/江偌绮（傲七爷）/Aioz": "S|shi xiang ni de sheng yin a 2024", "22秒\u0001Aioz": "#|22 miao", "COCO\u0001Aioz/Young 7": "C|coco", "痛快\u0001Aioz/董唧唧": "T|tong kuai", "算了吧\u0001Aioz/张天枢/刘思达": "S|suan le ba", "飞鸟和鱼\u0001Aioz/Dobi": "F|fei niao he yu", "summer\u0001keshi": "S|summer", "2 soon\u0001keshi": "#|2 soon", "WANTCHU\u0001keshi": "W|wantchu", "Jasmine\u0001蔡徐坤": "J|jasmine", "爱上你算我贱\u0001周汤豪": "A|ai shang ni suan wo jian", "其实不难\u0001郑润泽": "Q|qi shi bu nan", "白板\u0001郑润泽": "B|bai ban", "城外\u0001郑润泽": "C|cheng wai", "不见不离开\u0001郑润泽/队长": "B|bu jian bu li kai", "平行线\u0001郑润泽": "P|ping xing xian", "你\u0001郑润泽": "N|ni", "绽放\u0001郑润泽": "Z|zhan fang", "小胡同\u0001郑润泽": "X|xiao hu tong", "瞬\u0001郑润泽": "S|shun", "雨天\u0001郑润泽": "Y|yu tian", "夕阳落\u0001BlackTheDevil": "X|xi yang luo", "填满\u0001余佳运": "T|tian man", "蓝月亮\u0001BlackTheDevil/K.Zoom钟麒": "L|lan yue liang", "二十岁的站台\u0001罗言": "E|er shi sui de zhan tai", "烟花的台词\u0001罗言": "Y|yan hua de tai ci", "Hello（爱是怪兽）\u0001罗言": "H|hello（ ai shi guai shou ）", "Don't worry about me\u0001罗言": "D|don't worry about me", "我的世界一直下雨\u0001罗言": "W|wo de shi jie yi zhi xia yu", "洛希极限\u0001罗言": "L|luo xi ji xian", "小白\u0001郑润泽/罗言": "X|xiao bai", "该死的泪\u0001罗言": "G|gai si de lei", "一半晚安\u0001罗言": "Y|yi ban wan an", "后视镜\u0001罗言": "H|hou shi jing", "红\u0001罗言": "H|hong", "魔咒\u0001TINY7": "M|mo zhou", "天蝎座pt2\u0001罗言": "T|tian xie zuo pt2", "白色月季\u0001李佳隆/等一下就回家": "B|bai se yue ji", "极乐鸟\u00018bite": "J|ji le niao", "世界末日\u0001KANNA BUSH/李佳隆": "S|shi jie mo ri", "空白\u0001Pank/罗凯元": "K|kong bai", "别说\u0001KIV": "B|bie shuo", "有雨有雨\u0001罗湘骏eiteen": "Y|you yu you yu", "圣诞雪\u0001罗湘骏eiteen": "S|sheng dan xue", "心结\u0001罗湘骏eiteen": "X|xin jie", "海盗和美人鱼\u0001白静晨": "H|hai dao he mei ren yu", "左转灯 (1000 Times +1)\u0001派伟俊/mac ova seas": "Z|zuo zhuan deng  (1000 times +1)", "凭什么爱我\u0001TINY7": "P|ping shen me ai wo", "雨水节拍\u0001ksovii": "Y|yu shui jie pai", "到时说爱我\u0001step.jad依加": "D|dao shi shuo ai wo", "别对我说爱 （pt.2）\u0001Lucdm/Louis 1520": "B|bie dui wo shuo ai  （pt.2）", "illusion\u0001Louis 1520": "I|illusion", "BLACKBIRRRD\u0001GALI": "B|blackbirrrd", "KNIFE LUV\u0001CranetheBlue/林姿辰": "K|knife luv", "冬\u0001DRODUMANA/Tayii": "D|dong", "底牌\u0001Max李玄/邹沛沛": "D|di pai", "关于思念\u0001Max李玄": "G|guan yu sai nian", "明知故犯\u0001Max李玄": "M|ming zhi gu fan", "落花\u0001刘思鉴": "L|luo hua", "熊熊烈火\u0001张方钊/刘思鉴": "X|xiong xiong lie huo", "蚂蚁\u0001刘思鉴": "M|ma yi", "昼夜船\u0001刘思鉴": "Z|zhou ye chuan", "锚\u0001刘思鉴": "M|mao", "星河水手\u0001刘思鉴": "X|xing he shui shou", "爱也不爱\u0001刘思鉴": "A|ai ye bu ai", "说\u0001刘思鉴/孙盛希": "S|shuo", "天空天空\u0001刘思鉴": "T|tian kong tian kong", "天使\u0001刘思鉴": "T|tian shi", "耻辱柱\u0001刘思鉴": "C|chi ru zhu", "茶花开了\u0001加木": "C|cha hua kai le", "Crush on (Acoustic version)\u0001李浩玮": "C|crush on (acoustic version)", "胎记\u0001刘思鉴": "T|tai ji", "Track Mode\u0001Lil Asian": "T|track mode", "轮廓\u0001邓裕兴XDar": "L|lun kuo", "跟悲伤结了帐\u0001Gareth.T/揽佬SKAI ISYOURGOD": "G|gen bei shang jie le zhang", "早到的u\u0001Gareth.T": "Z|zao dao de u", "遇上你之前的我\u0001Gareth.T": "Y|yu shang ni zhi qian de wo", "去北极忘记你\u0001Gareth.T": "Q|qu bei ji wang ji ni", "颜色\u0001Gareth.T": "Y|yan se", "Wet\u0001ayin印/SASIOVERLXRD": "W|wet", "其实我会痛\u0001TINY7": "Q|qi shi wo hui tong", "favorite\u0001ØZI": "F|favorite", "彩虹\u0001刘思鉴": "C|cai hong", "单程票\u0001派伟俊": "D|dan cheng piao", "玻璃\u0001Gareth.T": "B|bo li", "留不住你\u0001ayin印": "L|liu bu zhu ni", "乡下的老鼠\u0001罗言": "X|xiang xia de lao shu", "Stay With Me Tonight\u0001Nxmad诺曼德/RICOTSOHOT": "S|stay with me tonight", "车窗爱 （Wind Luv.）\u0001Oce For张曦": "C|che chuang ai  （wind luv.）", "客客气气 COURTESY\u0001鹤 The Crane": "K|ke ke qi qi  courtesy", "小行星（B612）\u0001Max李玄": "X|xiao xing xing （b612）", "你在哪？\u0001elong/Lil Morty": "N|ni zai na ？", "全世界失眠\u0001刘思鉴/沙一汀EL": "Q|quan shi jie shi mian", "画殇\u0001刘思鉴": "H|hua shang", "时间零\u0001刘思鉴": "S|shi jian ling", "无足鸟\u0001ZEBIII/口": "W|wu zu niao", "坐上北上的列车\u0001方适": "Z|zuo shang bei shang de lie che", "这个我爱你没救（Gnasche）\u0001Max李玄": "Z|zhe ge wo ai ni mei jiu （gnasche）", "回到你身边 (不插电)\u0001h3R3": "H|hui dao ni shen bian  ( bu cha dian )", "有我呢\u0001郭一凡": "Y|you wo ne", "ON调\u0001吉他张/TOYOKI": "O|on diao", "悄悄话\u0001刘思鉴/后弦": "Q|qiao qiao hua", "雪化作泪滴 (Old Tape)\u0001Cheeze/Trazzy/雾明": "X|xue hua zuo lei di  (old tape)", "很怪很怪\u0001周言赫": "H|hen guai hen guai", "否极泰来\u0001FAMAS/泰格西": "P|pi ji tai lai", "垃圾桶\u0001袁一琦": "L|la ji tong", "Baller\u0001Hidoyard": "B|baller", "中国热\u0001UDG Records/Hidoyard": "Z|zhong guo re", "莲花\u0001Hidoyard": "L|lian hua", "终于等到花开\u0001Hidoyard": "Z|zhong yu deng dao hua kai", "星星\u0001Hidoyard": "X|xing xing", "跪下\u0001江辰": "G|gui xia", "锈 (我们两个都拉过勾)\u0001江辰": "X|xiu  ( wo men liang ge dou la guo gou )", "伞\u0001江辰": "S|san", "成全\u0001江辰": "C|cheng quan", "示弱\u0001Viima/redwhite": "S|shi ruo", "软肋\u0001Viima": "R|ruan lei"};
/* 专辑发行时间（网易云 publishTime，毫秒）：歌手页「按专辑」据此从新到旧排 */
/* 专辑简介（网易云专辑页文案，缺的专辑不显示） */
const ALBUM_DESC = {"116":"11.6 光的影子\n收录\n《我的我》\n《垃圾桶》\n《花火》\n《hahh》","2 soon":"美国德克萨斯州休斯敦的独立音乐制作人keshi于2018年8月21日独立发行的单曲《2 soon》。","45m²":"本张专辑是余佳运以“空间叙事”为核心概念进行的音乐创作，用音乐描绘都市青年的孤独与浪漫。通过细腻的创作和极简的制作，反映当代年轻人生活的“声音纪录片”。\n\n《在蓝色中醒来》\n窗外从日落到泛蓝，天黑前的蓝调时刻，是最诚实的光，它安静的摊开所有的心事…\n\n《我的问题》\n“我的问题”是生活中经常会出现的一句高频词，是真的认错，还是另一种逃避？ \n \n《防沉迷系统》 \n我们是否像逃避游戏监管一样逃避直面关系的真相。\n\n《瘦身男女》\n都市青年们不要因为身材问题而焦虑，希望大家都可以健康生活。\n\n《卸妆》\n卸妆具有双重隐喻——既指物理上卸去妆容的日常动作，也象征对人际关系的卸去伪装，表达在亲密关系的疲惫与对真实自己的渴望。\n\n《只在少年时》\n在某一天，已经成人的我们在梦中再次回到曾经读书的时光，以现在的眼光去再次感受当时的自己，是实现我们对未来的憧憬还是充满了遗憾？\n\n《超经意》\n爱你这件事就如呼吸般简单，却比钻石更坚硬。\n\n《北极圈》\n当人们在都市中不断自我内耗后，产生逃离念头，独自去北极追寻极光，极寒气候与孤独感激发了他对“距离”主题的思考。\n\n《祝你好运》\n关于那些未能好好道别的遗憾。","Aioz≠林昭良":"「Aioz≠林昭良」2025全新专辑\n\n欢迎进入Aioz的自我解构剧场。\n\n“Aioz”代表着舞台上的光芒、公众的认知、音乐赋予的角色与标签。而“林昭良”，则是褪去光环后，那个拥有平凡姓名、复杂情感、隐秘思绪与生活琐碎的真实个体。专辑名称中那个醒目的“≠”（不等号），正是这场探索的起点：角色的割裂、公众的期待与内心本真的探索。\n\n1.一厢情愿（feat.康熙）\n2.赖在被窝里躲雨（feat.杨豪）\n3.热水器（feat.队长Young Captain）\n4.飞鸟和鱼（feat.Dobi）\n5.周末的酒局\n\n6.小熊\n7.第七朵玫瑰\n8.旧夹克（feat.杨豪）\n9.雨天变得忧郁\n10.如果你想我 就戴上耳机\n\n专辑一共收录10首单曲，准备好一起聆听Aioz与林昭良的对话，或许，你也能在其中遇见那个被隐藏或忽略的自己。","Almost Perfect":"满舒克专辑《Almost Perfect》正式发布 两岸当红MC助力“孤神”\n\n90后嘻哈唱作人满舒克近日全网发布了他的最新个人专辑《Almost Perfect》，这张专辑的实体部分早在年初就已经发布，而且已经初版已经早早售罄。\n\n身兼模特、词曲创作人、嘻哈歌手等多重身份的满舒克是近年来最受关注的年轻华语嘻哈音乐人。从2010年尝试发布首支Mixtape《Young Jack》开始，满舒克凭借其多元化风格、贴近年轻人生活的歌词，逐渐被歌迷熟知。\n\n独立音乐人身份的满舒克2012-2015年连续四年被豆瓣提名年度最佳说唱音乐人，并且三次获得最佳说唱音乐人大奖。2016年，满舒克迈向音乐生涯的一个新的阶段，签约摩登天空旗下嘻哈厂牌MDSK，借助摩登天空的平台和成熟运作模式试图将嘻哈文化向更大众的领域发展。\n\n新专辑《Almost Perfect》中，满舒克将近几年的生活、经历、想说的话重新整理，每一首曲目都与当下他的状态息息相关。从Intro《Perfect》“I will be perfect”开始到结尾曲目《Lost》的“I lost myself tonight”，舒克用中间部分的13首歌曲对《ALMOST PERFECT》——近乎完美做了个透彻的诠释。整张专辑共收录曲目15首，除保留有舒克个人演唱的部分外，还邀请来众多圈内Homies——JONY J、Mai、TOY王奕、MC光光以及同属于MDSK厂牌旗下的TIZZY. T一并参与到不同歌曲的feat。值得一提的是在《ALMOST PERFECT》里，舒克还首次与来自中国台湾的Barry、荷兰艺人JAY WAY有了一次特殊的合作。关于《ALMOST PERFECT》，舒克把它当作是对过往的一个总结，也代表着内敛的他不曾开口想要对大家说的话，同时这张专辑也预示着一个崭新的开始。更加多变且不可定义的孤神满舒克，在承载着孤独带给他不一样的音乐之旅里将会给你们带来些什么？或许在即将公布的下一轮新专辑首发巡演里你们会找到答案。","Bicameral Mind":"二分心相，是一体两面的小宇宙\n当光子与情绪撞击，便开启了内在感官的无限迸发…\n笔于当下的状态，追逐内心与未来。\n打开《Bicameral Mind》，可以听到KWORLD这一年对于情感与生活的真挚，歌词就像是他内心世界的独白，肆意地，穿越迷雾笼罩的森林，去探索那个能寄托身心的Dreamland。\n\n这张EP在风格和企划上上保持了完美的统一性，同样适合无限循环。你依然可以听到坚韧、乐观、纠结、狂妄、深情、这些KWORLD世界里专属的特征，电子与R&B还有Hip-Hop等不同风格元素的巧妙融合，当然还有KWORLD那令人痴迷的声线。\n\n工作人员名单：\n总企划：虾米音乐寻光计划/FreejamSound\n发行时间：2019.3.22\n唱片编号：XA-033\n总统筹：虾米音乐人团队\nP&C：虾米音乐 www.xiami.com\n\n制作人：KWORLD@FJS\n混音及母带工程：KWORLD/Tune Lee\nA&R：Tune Lee/李亦翔\n文案 ：FreejamSound\n平面设计：朱珂橙\n实体发行：星外星音乐\n海外数字发行：风潮音乐\n总出品：北京阿里巴巴音乐科技有限公司","Born 2 Be":"18:00，房间里只开了一盏灯，才睡醒的他拉紧了窗帘，刺眼的光线是一件巨jb烦的事，2019年比想象中的冷，窗外的风还在吹。 这是做音乐的第三年，坐在沙发上刚挂掉他妈打来的电话，这通不到两分钟的电话还是跟上十次一样的内容，“吃了没？你这个样子，还不快去找个工作了！？”。 他一只手撑着头，另一只手上的烟灰快要掉到桌子上了。前一天晚上party的烂摊子还没来得及收拾，大屁股婆娘留不住，留下的是杂乱的屋子和散落满地的酒瓶，不过倒没留下啥味道，没人抽。手机账户弹出了三位数的余额，他都还没来得及皱眉头，这几个数字，就把他从宿醉拉进清醒的现实里。\n“艹他妈的”，他走进厕所，打开冷水，把整个头埋进了水池。三个月后，一张被取名为 的mixtape制作完成。 当头被一池的冷水淹没的时候，他巨tm清楚的知道 ，[有些人，一生下来就注定是要完成某些事情的。] < Born 2 Be>,Mac Ova Seas 首张个人mixtape。陈卓，1997生于四川省绵阳市江油","D.emo":"...............................................................","H.":"EP专辑《H.》2020年1月1日正式发行。\n个人首张专辑《HtFR》将在之后发布。","Hey Baby Abr":"小音乐合集《ABR LOV》不定期更新吧，就当小随笔了","How I Shine":"Top Barry首张个人Mixtape 《How I Shine》解锁完毕，正式上线\n \n把看到的世界都画在这纸上 风餐露宿也能踩着拍子唱\n少年的澎湃逐一展开陈述\n是泛着熠熠微光，被他逐一拾获的金块，历经打磨后，呈现独一无二的纹理\n也是恣意求索中，途径万里高空的颠簸，终于抵达上端的云层\n每个人都得自己走一遭这世界，No matter what we pack it up\n当下最真实的感受与经历，都将变成我们追逐的地平线上生猛的心跳\n离开的人、留下的相片，以及放慢的时间\n变成铺垫，变成瞬时的三天光明，也形成寻找的线索\n因为金子本就明亮的底色，彼此身影又将如何被捕捉\n \n当我们来到合适的地方，自有大放光彩的辽阔\n \nWalk it and take it ,\nLook how I shine!","Humble Swag GT Mixtape":"2022年马思唯4月发布了“Humble Swag”之后 紧接着发布了这张“Humble Swag GT Mixtape”续写“Humble Swag”系列\n\n封面设计：吴亦可goekika/罗亚楠Nad","IDOL":"《IDOL》是李大奔BENZO的第四张全长专辑，共收录12首原创作品，在秉持Hiphop态度和boombap、trap、808鼓组/贝斯等音乐内核的前提下，也囊括了传统爵士乐、百老汇等西方现代音乐的核心风格，并加入了戏腔、古筝、80年代中国港乐等东方传统音乐元素，flow与韵脚水乳交融，在强化Hiphop编曲突破与表达感方面，有更广袤的探索与思考。\n\n全专横贯电影、戏剧、美术、文学与典故的人文内容概念，充满宽容与责任感；亦兼顾了艺术与时尚视效表达，重新定义与诠释新时代街头偶像，饱含真诚与明亮。\n元素丰富、编曲精细、气质时尚，将艺术与态度、时尚偶像与街头文化发挥到极致，这既是李大奔在28岁的艺术表达决心：坚定、前进；也是属于李大奔对“IDOL”的理解和姿态：构建、改变。","Jasmine":"音乐制作人蔡徐坤与Soul二度邂逅之作《Jasmine》，追索一场栖居于幻想的梦境。歌曲风格更为多元复古，流行、爵士与灵魂乐融合，裹住虚妄的音乐幻影。同步释出的MV将复古都市街巷蔓延成梦境胶片：地铁车厢穿过晚风楼台，灯影酒馆里浮沉着的碎影，茉莉香过境——触不可及却无处不在。\n\n歌名“Jasmine”是作曲完成后的灵光一现，如果说《Deadman》讲述了“向死而生”，《Jasmine》则讲述的是“生而幻觉”，讲述爱如何仅存于意念却真实改变你，纵使如影逝去，亦在灵魂刻下印记。“茉莉”，本不存在，是飘忽不定的影，也是秘而不宣的响。这支幻觉中的符号，仅是存在于意念中的美丽名字，梦醒化作白色花瓣上一颗如诗的痣。\n\nChasing a figment of love, you realize even illusions have the power to transform you.\n跟随《Jasmine》，逐爱之幻影，方知轻云亦有骨。","Leave Me Alone":"不会像当初天真的相信任何一句承诺。","Popgun":"先锋音乐人Kc，2020首张EP《Popgun》蓄势来袭，《霓虹旅店》《我喜欢你离我远一点》《极简》已装弹完毕。整张EP依旧由Kc一人包揽词曲创作，破界，跳脱，无谓规则。于他而言，犹入无主之境，解构自我，重塑概念，主导新的世界。\n\n《霓虹旅店》\n星际牛仔穿梭于银河边际，霓虹旅店已人满为患，气流划破了云层，相爱的人穿越暴风雨去观山海与棕榈树。到达位于终点站的目的地，放慢步调享受霓虹的熏陶，声色犬马之间，快要迷失在这浪漫无罪的梦幻世界里，不设限制的舞步，也再没有人识得我们面目，放肆地想要就这样相爱到底。\n\n《我喜欢你离我远一点》\n也许天生不在同一个纬度，每一句交谈都是在无谓浪费彼此的时间。耐心已然告罄，Lay back的人永远get不到我的点，完全不想委屈自己与不对盘的人有任何交集。所以诚实地给你一个中肯建议，不要再分心思打听我喜欢什么，我喜欢你离我远一点。\n\n《极简》\n仿佛被触碰到了某个不知名的开关，一切都开始如化学反应般急速升级。一幅画只有一个主体，所以用双眸代替相机，眨眼敲下快门，脑海中为你单独分区，存储一整套写真集。我可以纯粹到底，也可以主动出击，就算是悬崖也义无反顾，我承认是我不喜欢“后会无期”这个词语。","Songs 4 Ladies":"奉献给女士们\n\"S4L\"","Swag&Dollar":"旁人给他贴满标签：东北Rapper、R&B最强新人、男团练习生、街舞老师。\n外界看到的是多元身份的光鲜，却看不见十年音乐路上藏起来的狼狈。\n\n十年说唱生涯，留下的不只有旋律和韵脚。\n解不开的现实枷锁，压在身上的重担，\n还有无数个深夜，无尽的拉扯、争吵与自我消耗。\n\n二十七岁，只身奔赴成都。\n斩断退路，和自己赌最后一把，给人生一个交代。\n困在循环往复的枯燥日常里反复挣扎，\n一边被迫权衡现实、迎合世俗、换取生存，\n一边死守底线，不肯丢掉骨子里最热爱的音乐。\n\n总随口说着撑不住就原路返回，\n但所有人都看得通透，\n音乐早已是戒不掉的执念，一辈子都不可能放手。\n\n沉默蛰伏，暗自较劲，\n他始终笃定，属于自己的荣光与价值，迟早会如约而至。\n\n这张《Swag&Dollar》，是他与现实的正面对峙。\n既要独一份的街头态度，也要脚踏实地的生存底气。\n不必妥协，不必二选一，\n这一次，理想与现实，热爱与筹码，鱼和熊掌他全数拿下。\n\n【特别鸣谢艺术家SASIOVERLXRD倾情助阵】","Truthfully":"我怕没说完话 我怕u know If I die young\nsomeone said 人不在手上 抓不住得放\n可是 当初明明是\n你的滚烫\n灼伤我的滚烫","Ultrasound 乐之路 1997-2003":"Ultrasound指的就是“超音波”。在医学上，透过超音波仪器，父母们可以了解并纪录婴儿在母亲体内的成长过程。因此，陶喆将这个概念援引至他的“乐之路1997-2003”专辑中，让乐迷们可以在聆听专辑的过程，完整感受他“在6年内产下24个小孩”的心情点滴。\n\n从1997年初试啼声的R&B佳作 “飞机场的10：30”，到1999年充满放客能量的轻快民谣“找自己”，2002年赤裸着上身随着硬式摇滚乐风呐喊唱出 “黑色柳丁”，陶喆 的三张个人专辑－“陶喆同名专辑”、“I’m OK”、“黑色柳丁”－总是可以带给乐迷们崭新音乐风格的惊喜创意；“沙滩”、 “天天”、 “爱，很简单”、 “普通朋友”更是脍炙人口的情歌经典，这些作品共同引领了华语流行乐坛的“R&B新浪潮”。精选自这三张专辑的11首个人代表作，以及6首全新作品，加上7首陶喆私藏的试听demo，陶喆的“Ultrasound乐之路1997-2003”不只要让大家听见他的音乐，更要让大家看到他在音乐生活里的创作概念与想法。\n\n全新首支单曲 “今天没回家”便是融合了最in的2 Step两步舞曲与传统二胡国乐，以上海作为想像场景，刻画出迷失在繁华霓虹、纸醉金迷的夜生活男女图像。轻快摇滚节奏仿若奔驰在无尽公路的“Run Away”，则是叙述“焦躁的想从茫然的现实中逃离”的自我追逐心境。由曼陀林、苏格兰风琴、木吉他、人声编织而成的 “寂寞的季节”，利用四季递嬗更迭的景物变换，映照孤独恋人在回忆中独自穿越的寂寞心情，是陶喆 难得一见的简约民谣小品。不同于前三首作品围绕在“迷失、逃离、寂寞”现代都会主题，轻松感受的“我喜欢”便像是面对快速生活压力时的短暂出口，多了点从容，多了点天真。在Bonus CD里收录的歌曲更是会让所有陶喆 乐迷爱不释手的珍贵版本。其中包括陶喆 最满意的 “天天”2003最新录音室版本、象征他歌手生涯起点的 “飞机场的10:30”原始demo、从数位录音棒转录出来的 “黑色柳丁”写作概念素材、 “沙滩”的acapella美声试听及吉他演奏两个版本、在录音室与吉他手排练 “普通朋友”编曲的现场录音、早在1993年就完成的 “爱，很简单”英文试听版。这些首次曝光的私密录音，将是走入陶喆“乐之路”的必备收藏。\n\n不论是已发表的、未发表的或正要发表的，这些由陶喆在6年内辛苦孕育培养的“24个小孩”将陪着我们一起回顾他在“乐之路”上的美丽时光，也将随着我们一起走向陶喆 充满未知可能的精彩未来\n\n3张专辑、12项金曲奖入围、数不清的大小奖座，陶喆在短短五年里开创了令人瞩目的华语音乐奇迹。陶喆在音乐之路上坚持的究竟是什么? 在华语快速发片的竞争市场中, 他凭什么能够依然坚持慢慢发片, 却每一次都引起那么大的赞叹与支持! 因此，陶喆决定在2003年以“三位一体”方式逐步而深入带领歌迷朋友解开他这段美丽音乐时光的神秘面纱。\n\n首先,即将在8月14,15,16日于香港开跑的”Soul Power”个人售票演唱会，陶喆将首次登上他的出生地-香港极具象征意义的的红勘体育馆，与来自各地精挑最棒的乐手一起演出一场”音乐至上”的听觉盛宴，演唱所有成名代表作。\n\n8月8日推出的双CD概念精选辑“Ultrasound 陶喆乐之路1997-2003”, 是由11首经典代表作（”飞机场的10:30” 、”找自己” 、’’黑色柳丁” 、“沙滩”、“爱，很简单”、 “小镇姑娘” 、“天天”…等）、加4首全新单曲及9首珍贵Demo、Acapella特别版本集合而成的，是陶喆从最初到当前在音乐领域里辛苦付出的多样成果展现, 我们可以从中听到’沙滩’的多种面貌, ‘黑色柳丁’的原始构想, ‘天天’的2003陶喆全新最爱版本。\n\n而在台湾与美国两地陆续拍摄中的DVD纪录片”Ultrasound”(超音波)，以创作音乐好像生小孩般的奇妙隐喻,丰富精采的忠实呈现了陶喆在这5年的创作旅途上，细心孕育、照顾、生产出音乐宝贝的过程点滴,让所有歌迷朋友可以一窥陶喆创作音乐的秘密。\n\n都会主题三部曲：逃离．迷失．寂寞\n\n2003推出的4首全新作品中，除了特别为中国大陆麦当劳制作的广告歌曲 “我喜欢”之外，其他三首作品像是为现代人面临沉重生活压力时所谱写的“都会主题三部曲：逃离．迷失．寂寞”－有仿若奔驰在无尽公路，焦躁地想从现实压力逃离的“Run Away”、迷失在夜生活灯红酒绿物质追求中的 “今天没回家”、深挚动人描绘现代人寂寞的acoustic吉他民谣 “寂寞的季节”。这同时也是陶喆目前在他的音乐旅途上尝试寻找全新出口的创作心情写照。\n\n2003最新2步酷乐：今天没回家\n\n1997年初试啼声的R&B佳作 “飞机场的10：30”，1999年充满放客能量的轻快民谣“找自己”，2002年又出人意表地随着硬式摇滚乐风呐喊唱出 “黑色柳丁”，三张专辑分别带给乐迷们风格迥异的惊喜创意，音乐天行者陶喆在2003年夏天又要让大家体验前所未有的陶式魅力 － 全新单曲 “今天没回家”以时尚的2-Step两步舞曲融合复古的二胡国乐，营造出最浪漫浮靡的夜生活景致。透过一位想像的上海十里洋场寻欢客，陶喆藉古喻今深刻描绘了现代都会人迷失在繁华夜里的孤独心境。这首歌的还有一个有趣的创作缘起, 来自于陶喆小时候的生活环境, 因为爸爸是西洋音乐爱好者, 而妈妈是京剧名伶, 所以陶喆常常左耳听Beatles, 右耳听京戏吊嗓子, 所以这首歌正是反映出他小时候的音乐影响。\n\n唱片公司为了表现这首歌“纸醉金迷，红男绿女”的浮华场景，特别邀请了曾为Levi’s牛仔裤、日本与德国MTV频道、The Face时尚杂志绘制网络动画与平面插画广告，以“爱丽丝梦游仙境”的主题为Swatch设计了两款2003春夏新表的英国人气插画家Craig Robinson制作动画MV。Craig擅长以电脑画素(pixel)作画，成名代表作是将欧美流行巨星如The Beatles、Michael Jackson、Madonna、Eminem、Linkin’ Park 等人作为描摹对象的 “迷你偶像minipops”计划，目前全球已有超过600位名人收录在他的作品集中。身为华语音乐世界“R&B教父”的陶喆，经由这次的跨国合作，也将成为此项计划的“首位华人音乐迷你偶像”！","Yu":"比起文字介绍，更喜欢把想说的放在歌里。\n音乐就在这，欢迎来到Yu的世界。","pain is good":"ksovii 2023全新EP[pain is good]\n \npain is good…\n这并不是在讲一个道理\n它仅仅是一个陈述句\n形容来自ksovii的一些感受","skeletons":"美国休斯敦独立音乐制作人Keshi签约环球音乐旗下厂牌 (Island Records) 后的首张EP《skeletons》发布，包含两首先行曲——夏日热单《summer》以及《atlas》, 之后keshi也会有更多的新作品和大家见面！","trust me":"你愿不愿意相信一个傻的只相信爱的人？\n在sunkis的世界里，爱就是一个简单又执著的事。\n会说的情话不多却让人一听就懂，\n简单的词汇是他的单纯，舒服的声音是他的诚恳，\n开门见山的唱出自己的实话，哪怕是一种盲目也不后悔。\n\nsunkis的声音不强调高音穿透，还带有着一点刚学中文的咬字，\n温暖又舒服的感觉犹如自己的个性，\n在一群男生中就是属于最好相处的那位。\n\n在新乐园的音乐脉络下sunkis找出了别于其他人的诠释，\n这次不煽情，一位温暖诚恳的R&B歌手来帮大家调个味了。","不在乎":"这是一首具有典型YKEY风格的作品，歌曲使用吉他为主要配器，搭配YKEY低沉磁性的声线，将悲伤无奈的情绪展现得淋漓尽致。我不在乎谁是否在乎我，在乎如果难过，那它就是错。","不如不见面":"不是看两部电影就能学会攻略的\n恋爱到了最后也都无关风月了\n那关于什么呢？\n那关于什么呢？\n那关于什么呢？\n那关于什么呢？\n那关于什么呢？","世界末日":"[《世界末日》下辈子，还做你的唯一。]\n\n黑暗将至，黎明无期。\n\n眼前正在发生的，已经过去的，尚未知晓的。\n不知道什么是清醒也不知道什么是梦境。\n\n腥红的天空是整片大地最后的彩色。\n眼前已是满目疮痍，我最后的念头只想抱紧你。\n\n如果时间回到起点，这一切还会发生吗？\n\n在那个平行宇宙里，我们一定会有更好的未来吧。人生渺茫如同沧海一粟，每一天都在浑浑噩噩中度过着，挣扎着。可当你出现的那一刻，彻底改变了我的一切，我的世界像是被颠覆了。\n\n可惜，现在被颠覆的是整个世界。\n\n塌陷的房屋，断裂的桥梁，周围的一切一切，我们已经无路可寻。\n这辈子就算了吧，如果，真的有如果，下辈子我一定还做你的唯一。\n\n发行公司：南京星沅文化娱乐发展有限公司\n宣传营销：北京壹麦文化发展有限公司\n\n该专辑歌曲词曲、录音、录像作品版权均属南京星沅文化娱乐发展有限公司所有或被授权使用，未经南京星沅文化娱乐发展有限公司书面授权，严禁以任何方式使用。","九月底":"有一天，你会觉得等待和被等待都是一件美好的事情。等下次再见面的时候，我们都将会成为更好的自己。","亚热带季风气候":"梅雨在窗上刺绣时，我总想起你寄来的信。邮差骑着老式自行车穿过青石巷，车铃摇落一串水珠。那些潮湿的钢笔字在泛黄信纸上晕开，像极了我们始终未干的思念。\n\n台风季总在立夏后汹涌而至。玻璃窗在风雨中震颤，我们守着忽明忽暗的烛光。我教你辨认气象云图上的螺旋纹路，说那是南方亚热带季风气候特有的情书密码。雷声碾过天际，你温热的掌心覆住我的手掌\n\n最怕清明时节的回南天。水汽攀着墙壁蜿蜒而上，霉斑在相框边沿悄然生长。你寄来的热带植物在阳台生了根，当东南风再度捎来咸涩的问候，我忽然读懂年轮里那些潮湿的褶皱——季风年复一年，是在亚热带的皮肤上镌刻下的古老情诗---《季风来信》","今晚的星星也很亮":"2020年频频出现在大众视野的emo rapper Lucdm携手旋律天才忧郁女声elena在这个冬天为大家带来这首既温暖又孤独的冬日恋歌，希望能抚慰你孤独的灵魂。\n同时Lucdm也发出这首歌的remix版本，大家可以参与进来创作自己的版本。","仲夏之夜":"夏天想和你一起 听着歌玩着手机 我的眼里都是你xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx","低维度躯体改造":"我们被改造，向上、向下；向不同维度，或高、或低。\n\n我们被无数声音包裹，它们站在崇高的方位，企图告知我们以真理。\n我们活在现实，却身处于虚伪之中。我们顺应节奏，我们渴望被改造。\n\n时间流动，日夜不休。我们戴上面具、我们装上铠甲。\n时间静止，我们得以停下来思考。改造抑或依旧？究竟何谓进化，何谓退化？\n\n什么是答案？","你不应该离开我":"混音：h3R3\n母带：h3R3\n制作：h3R3\n吉他：Nick曾令伟\n和声：蔡燏Blazo\n弦乐编写：DiESi\n录音：闫泰宏/1337studio","侠盗猎爱手":"Monday to Friday\nFriday to Saturday\nSaturday to Sunday everyday\nI’m in luv with you","偷心":"Sasi再次携手Swimming创作新单曲\n依然保持Sasi的作品独特风格。","八都坊":"CHEEZE * REDBOI\n来自4X4 Label","养猪の王":"2020马上就要结束了 和粉丝们一起写了这首歌 送给他们也是送给我自己的 2021让我们所有人一起加油！","再次爱上你":"人生海海，浮生若梦\n在这片人世间的梦境里，我将我们的感情视作世间最珍贵的东西\n纵使岁月变迁，旧时光景早已远离，再次回想起你和美好的曾经，依然会有深厚的感情流于心底。\n\n \n2022改编版《再次爱上你》全新上线，实力唱将金润吉再度演绎，一开嗓的真假音依然是震撼人心。在柔情的曲调中，极具穿透力的嗓音将歌曲的故事性表现的张力十足！","再见":"张震岳最近不断有新音乐搞作，继5月推出EP《马拉桑》，6月17日即在香港红馆举行场摇滚自由的“马拉桑派对演唱会”， 随即又在7月推出另一张EP《再见 Goodbye》。 \n 张震岳一向喜欢玩即兴，相信在这张EP内叁首新歌再见他的幽默搞鬼曲式！ \n「再見」ＥＰ就是要告訴你，離別的感覺是什麼！再見之後是不是真的會再見？再見之後是不是真的就再也見不到？答案都在音樂裡，而聽完的感覺就會是真正的答案。","几分之几":"那些关于“你是我的几分之几”的执念，最终都变成了“因你完整过”的温柔释怀。﻿\n我们总在感情里追问彼此的分量，却忘了某个人出现的意义，本就是让残缺的灵魂，短暂又完整地相拥过。﻿\n这是唱给每个曾深爱过、失去过的人的歌：你不必成为我的全部，却早已是我生命里，无法分割的那几分之几。","初恋那件小事 电视剧原声带":"《初恋那件小事》是由芒果超媒、芒果影视、芒果娱乐出品，北京沣禾汇文化传媒联合出品，綦晓卉执导，赖冠霖、赵今麦、柴蔚、王润泽领衔主演，王博文特别主演，朱近桐、陈柯帆、李希萌等主演，徐海乔、吕一友情出演的电视剧，于2019年10月23日首播。","别再找我的麻烦":"累计播放量超10亿的唱作人YKEY发行全新单曲《别再找我的麻烦》","别对我说爱（pt.2）":"封面：YaWeekii 混音母带：drippinshawty 你别对我说爱我早就免疫...","别说":"2023年KIV第一支个人单曲《别说》上线。\r\n\r\n人类发明语言，他们用语言描述拂过肩头的夏夜晚风或掉落发间的深冬白雪。却无法解释当下那一刻脉搏为何加速跳动。\r\n\r\n封面设计：周瞳","半情歌":"「一半的 情歌我唱完全 \n怎么还另一半空缺\n原来剩你点头 说那一句yes」\n\nstep.jad依加全新R&B单曲《半情歌》全球上线，把这首歌曲分享给另一半，让TA帮你完成这首《半情歌》","发生在闷热夏天":"好像夏天一年比一年久\n故意赖在我的皮肤上\n最先记住的是什么？是触觉吗\n还是最先忘记的是触觉呢\n已经让自己忘记了许多\n还是闷闷的 心里闷闷的 窗外闷闷的\n房间里也闷\n想排解\n没有办法排解\n被闷热的空气包裹住\n呼吸不上来\n\n01.\n我经常问自己一个问题，“到底是为什么会变成现在这样”. 时间久了，它也像我的其他问题一样飘向天空，消失在了太阳里面.\n02.\n只在很小的时候看到过萤火虫.\n03.\n是愤怒之下吼出的词句更刺耳，还是权衡过后的轻言细语更伤人呢？\n04.\n睡不着，但是如果大家都不睡的话，我就要睡觉了.\n05.\n有点累了，时间停下吧.\n06.\nMake love not war.\n07.\n开始吧医生，有什么东西拿掉就好了，不用告诉我.\n08.\n是过程还是结果呢？我的痛是真实的，我在万米高空看到的风景也是真实的吗.\n09.\n好用的洗衣液推荐一下.\n10.\n第一句有点cult.\n11.\n天蓝色的彼岸.\n\n这张专辑适用于在任何场景下进行收听.\n再多留点时间给音乐\n再多留点时间给音乐\n再多留点时间给自己\n多留点时间给自己\n感谢各位留给我的这四十分钟\n生活还要继续\n那么\n就让奇迹-","告白":"由BENZO演绎2023第一首“Keep It Real”说唱单曲《告白》；每座城市都有它的“湖滨”，每个人都有一个专属于ta的凌晨，歌是你的，别人带不走。","喜头悲尾":"像是在拍一部喜剧电影，喜头悲尾又一页。\n像飞蛾扑火献身，湮灭灰飞。","在你身边就失去超能力":"每个女孩心中的男孩都是超人，当女孩站在男孩旁边时，他就失去了超能力。","坦白":"OK, 我坦白交代，这样的Know式R&B值得单曲循环all night！\n\n在2021年最后一天，KnowKnow化身Mr. Enjoy Da Melody，发布全新单曲《坦白》，为过去的这一年画上完美的句号。在《坦白》中，所有真情流露自然，它能让你感受到充满爱意的温暖，也能带你领略柔情似水的陪伴。\n\n这首歌洗脑的旋律仿佛拥有让人欲罢不能的魔力，在字里行间展现出他在感情中细腻的一面，塑造出了更加成熟，却不失温情的个人形象。KnowKnow用深情的歌词和别具一格的编排，营造出属于Mr.Enjoy Da Melody的浓烈氛围感；以极具辨识度的唱腔和嗓音为媒介，为外界展现了一个专属于KnowKnow的R&B的世界。\n\n早先在网络上的歌曲曝光使得这首歌受到持续关注，如今《坦白》录音室版本的释出没有辜负大家的等待。在所有人回顾过去一年里的点滴，等候着新一年的如约而至的那一刻，《坦白》的旋律开始响起，开始陪伴着我们进入下一个365日。\n\n对于KnowKnow来说，2022年同样会是作品高产的一年。在原曲基础上，1月初会特别推出《坦白》钢琴版，配合温情MV，给听众一个贴心的惊喜。新的一年，KnowKnow仍然在不断精进音乐造诣，大方展示真实状态，用好音乐说话。\n\nThis new year，让我们一起enjoy来自Mr.Enjoy Da Melody的浪漫《坦白》。","城外":"就算爱已围城 我却在城外\n\n郑润泽全新单曲《城外》正式上线！","大牌走在东里路":"大牌在东里路 东里路无大牌 \n\n这是一张几个废哥们在东里路做的mixtape\n\n版权所有：郑州维斯缇德文化传播有限公司","天台爱":"原来我是春天的花蜜\n为了遇见你不停的打喷嚏","奇迹发生前的准备工作":"什么是奇迹？\n奇迹什么时候才能发生？\n奇迹发生前需要准备什么？注意什么？\n真的会有奇迹吗？\n真的需要准备吗？\n已经做好准备迎接它发生的\n还能叫奇迹么？\n\n01.\n上一次对天空充满了期待，是什么时候？\n\n02.\n我有台很旧的游戏机，已经打不开了。但每次拿起它都会按一按开关。\n\n03.\n试过洗发水流进眼睛里的感觉吗？为了洗干净眼睛，就算睁眼很痛也要把脏东西冲掉！\n\n04.\n躲在海浪里，鲸鱼从我的头顶跳过去了。\n\n05.\n我望向窗外，看见了这个世界，这个世界是红色的。\n\n06.\n很久很久以后，恶龙看向拿着剑一步一步走近的勇者，也并没有看到从前的自己。\n\n07.\n所以，是从那时候开始，就不一样了。\n\n08.\nExpecto Patronum！\n\n09.\nMoooooooooooooood.\n\n10.\n好像看见过一次流星。\n\n好了，那么就暂时先告一段落。\n本张专辑可以在：\n天黑后些许拥堵的高架桥上\n刚穿过云层停止颠簸的机舱里\n深夜无聊复盘生活后的耳机中\n情绪稳定时\n情绪不稳定时\n伤心难过时\n不伤心难过时\n等\n环境下收听。\n\n感谢各位","小城":"我不再走进你住的那座的小城………","小白":"在纯白色的季节 \n有抒情歌讲离别\n用曾经的拥抱\n来度过这次冷夜\n\n我永远会记得 属于我们的瞬间\n有太多说不清的 就让我们都寄托在 这一场的雪里面\n直到模糊亏欠\n我们看着它融化到指尖\n化成水 扩散着我的想念 Merry Christmas","巨像":"新锐唱作人刘思鉴首张原创EP「巨像」\n言语间的过多猜测，意识薄弱的年龄增长，隔着屏幕的好奇窥探，过分表现的离合悲欢.. \n现代年轻人在不愁温饱的背后，是一座座巨大的神像，平静的现实到底会使人丧失斗志，还是给了我们更多思考的空间呢？\n把疑问具象化\n把具象巨像化","异乡人":"谟西Mercy最新个人专辑《异乡人》正式上线！\n\n专辑灵感来自于加缪的小说《异乡人》，灵感来自于加缪的小说《异乡人》以及洛夫克拉夫的同名小说《异乡人》。谟西描写了一幅真实且冰冷的异乡人群像，把自己的flow运用和押韵讲故事的能力发挥到了极致。专辑由新锐制作人牟子杰、Chief Maloney编曲制作，金牌制作人王晓夫监制，融合经典的gospel、soul、jazz和blues采样将传统的律动和优雅的色彩带入到了hiphop的节奏中。\n厂牌家里屯全员参与录制，并请来了GALI、邓典果DDG和P-Kid助阵，是一张兼顾叙事性和音乐性的诚意之作。","很怪很怪":"没有谁是坏人，只是爱情古怪难猜。满心规划的故事仓促收尾，相爱时互相纠缠，告别时一紧一放。倾尽所有依旧留不住，回忆被拒之门外，只剩独自消化失恋的怅然。","情感问题":"抱着吉他在屋顶\n边弹边唱数着星\n伴着夜风拂过树叶的声音\n最近碰见点问题\n大概是关于感情\n差点让我失去生活的重心","我们来自不同地方：巴蜀之地":"“我们来自不同地方，但那些都不重要，我们用音乐说话！”\n\n--\n\n大家好，我们是网易云音乐·原创音乐年度扶持计划「石头计划·第五季」新锐之声！我们来自不同地方，经过三个月层层选拔，以不同地域之名集结至此。我们儿时最常听见的乡音、喜欢上音乐的契机、投入的时间和精力、目前得到的反馈……都不太一样。但，那些都不是最重要的！\n\n环境和经历塑造我、影响我，但不能定义我。我们带着不同的基因从不同的土地生长，长成属于自己的独特形状。我们来自不同地方，但音乐是我们热爱的共同语言。将那些不重要的统统抛开，带着个性冲撞、制造我们喜欢的声音。希望这些不设限的、如同方言一样野蛮有生命力的声音，会突破一些固有的预期，闯入你的耳朵。\n\n这一次，我们用音乐说话——\n\n--\n\n石头计划第五季收官合辑EP.06\n\n《我们来自不同地方：巴蜀之地：是辣的！但不是只会玩辣的》\n\n巴蜀之地的人们，既有着热辣的基因，也有着温暖沁人的、难以被轻易觉察的柔情。石头计划第五季合辑EP.06收录了来自巴蜀之地赛区（四川、重庆）的音乐作品，带你领略滚烫中的细腻悦耳、热辣中的柔情万分。\n\nTrack 01 念慈《sleepin' on my pillow》\n\nTrack 02 简单对话 A Little Conversation《走吧，我没想过这是最后的家》\n\nTrack 03 弱水WeakWaves 《潮疑》\n\nTrack 04 宋恩泽《00:01》\n\nTrack 05 及时撤退Jane’s Fallback《孤独的流浪者》\n\nTrack 06 果然乐队《旧色回忆》\n\n【关于石头计划第五季】\n\n石头计划是由网易云音乐发起的原创音乐扶持计划，旨在为原创音乐人提供全方位、创新性和系统性的扶持，挖掘打造“下个音乐时代”的音乐新星。我们愿为每一位原创音乐人提供自由生长的土壤，一同推动中国原创音乐最好时代的到来。而你的聆听、你的见证，便是石头计划的非凡意义所在。\n\n2023年，网易云音乐·原创音乐人扶持计划「石头计划·第五季」分设九大赛区，深入挖掘来自各地的原创新声。经过三个月层层选拔，10000+音乐合伙人+评委团联合评选，1000000+ 云村全民伯乐热血参与，数十组原创新锐从上万组音乐人中脱颖而出。现在，请聆听TA们的声音。\n\n出品：网易音乐人·石头计划\n\n出品人：赵宗\n\n监制：陈静 / 唐晶晶\n\n项目策划及统筹：江里岚 / 林可涵 / 张嘉宁\n\n企划宣传：江里岚 / 林可涵 / 张嘉宁 / 李科瑾 / 董毅博 / 颜钟荃\n\n艺人统筹：崔恩京 / 秋葵 / 卿沁 / 季秋洋 / 张瑷嘉 / 崇高 / 闫倩莹 / 郭莹 / 谢晓倩 / 朱烨琳 / 潘俊\n\n视觉设计：90 / 周海弋 / 胡天琦 / 刘娅迪","我宝贝":"(｡ì _ í｡) #老歌新发##我宝贝重置版#\n这次要收藏好不要整丢了#讨喜的多比# : & \n : & \n :","我最喜欢冷天气":"Dee全新R&B原创单曲年末来袭！描绘一幅冬日景象，寒冷的冬天适合和音乐来个拥抱。","我的爱没前奏":"罗森涛全新R&B力作《我的爱没前奏》浪漫上线\n🎵 “我的爱没前奏，像这首歌。”\n罗森涛用温柔的嗓音，唱出一段没有前奏的爱情告白。R&B曲风流淌出心动的节拍，细腻歌词诉说深藏的情感——遇见你，心动无声，却想让你明白。\n“你出现的那一刻起，有那么几秒忘记呼吸。”\n这是一首为爱情而写的歌，没有铺垫，没有遮掩，像最真实的心跳。听着罗森涛的演绎，心底里也浮现出了你的TA？\n当旋律响起，心跳加速。是Say Yes？还是沉默不语？答案或许就在这首歌里。","我的阁楼":"我想你陪我度过春和秋\n怎么找也找不到离开你的理由","我知道（IKNOW）":"来自新晋音乐厂牌聚星未来Top Star，李学仕，Alvin艾尔文，Sapling的全新单曲。\n\n我知道这一切都只是我解不开的心结，我知道你早就离开我的视线。停留在雨天，希望靠瓢泼留住她。如果雨能听见我的祈愿，它也许会说：“我知道，她也知道......”\n\n@聚星未来Top Star","戒断反应":"“致命病菌太夺命\n我却没办法逃走”\n戒断反应 By Kc","抬头":"“你喜欢南方的天气吗”","挚友":"有谁能住进你的「挚友」名单里？\n\n是能保守秘密的交心好友\n还是那个从不敢表明的真心\n\n从 3310 传简讯寄托心意\n到 MSN 状态中的专属密码\n10 年过去了\n如今，个人社群可限定的私密心事\n我们都在不同媒介里\n试图维系着不愿分开的情感故事\n\n周兴哲 2023 首支自翻唱单曲〈挚友〉\n他以饱满丰富情绪的歌声\n替你献声，守候生命中最私密的那个人\n\n----------\n\n在 周兴哲即将出道10年之际，这些日子他的歌曲让你想起了怎样的过往？触动哪些感动？\n我们征求彼此因着Eric的音乐，直接或间接、喜悦抑或痛苦、就算压抑，也毫不保留的互动故事。\n获选者有机会成为周兴哲十年作品企划的一部份，希望交换彼此的故事，用音乐记录这些年，我们一同成长的路程。\n\n◆ 活动办法 ◆\n01. 把你的故事寄至mstaraegk@gmail.com 与我们分享。信件寄出，即代表故事内容提供商同意星空飞腾对其故事内容享有著作权法所定之著作人格权及著作财产权、对所完成之视听著作，包括但不限于享有增删修改之权利。\n02. 故事内容提供商对将来延伸的收益或使用无报酬请求权，亦同意放弃其可能得主张之肖像权、人格权或其他相关权利。\n03. 故事提供之获选者会有神秘礼物一份。","摘月亮":"我是个天文学家，他们发现了星星，我发现了你。","敏感 (LH x Z.TAO)":"光速奔跑的年代，难免偶然飘来的焦虑和敏感，歌手鹿晗再次将视角聚焦在当下人们常会遇到的焦虑情感中，用他独特的声线诠释了那些细腻脆弱和想逃离的瞬间。在鹿晗与黄子韬默契的诠释里，不觉间也给这首歌增添了些许随性和自在。","无人提起":"悲欢喜乐全因你起 \n\n最后连名带姓将你归还人海 \n\n遗憾我的终点是他的起点 \n\n明白爱不会凭空消失 \n\n爱只是被替代 \n\n可惜再也没如果 \n\n因为故事不再继续","旷野":"《旷野》：Z世代情感图鉴中的自我凝视与温柔抵抗\n\n郑润泽的专辑《旷野》不只是一位年轻唱作人的音乐自白，更是一张以旋律为笔、以歌词为墨绘就的Z世代心灵地图。专辑名称“旷野”本身便是一个充满象征的隐喻——它既是外部世界无边无际的未知与空旷，也是内在情绪领域中那种未被完全规训、自由生长却也偶尔荒芜的精神景观。整张专辑穿梭于城市生活的缝隙之间，在电子节奏与抒情旋律的交织中，完成了一场关于爱、孤独、成长与自我和解的深度对话。\n\n专辑在主题上呈现显著的二元共生。《白板》中“画了擦，擦了画，是我们，也是风景”道出了青年身份的动态建构性，而《无关紧要》里“从此以后，像是无关紧要的一人”则赤裸裸地揭示了数字化时代中个体的疏离感与存在焦虑。这种对“自我价值”的追问贯穿始终，在《心愿》中化为对“失而复得”的渴望，在《想念你的日子》中演变为褪色记忆里的温柔挣扎。郑润泽敏锐地捕捉到了这一代人在高度连接社会中反而更易陷入的情感困境——正如《废话文学》所轻吟的，“说废话也有用，很简单又直接”，仿佛在用一种举重若轻的方式，重新确认微小对话中蕴藏的情感真实。\n\n在音乐表达上，《旷野》展现了丰富的文本层次。歌词中大量使用自然意象（“草尖春风细雨”“午后阳光”“落叶”“大雨淋湿孤单城市”）作为内心状态的外化，形成了一种私密却又普世的诗意系统。同时，专辑不乏对当下青年语境的直接指涉：《其实不难》中“示爱不需要分先后”带着恋爱脚本瓦解后的直率，《哎呦》里“借着风想念”则是对无法抵达之情感的悬浮处理。这些歌曲共同拼贴出一幅既浪漫又务实、既渴望永恒又深知流动的情感肖像。\n\n更值得关注的是专辑中贯穿的“温柔抵抗”姿态。无论是《晴朗天空》中“我站在前面替你挡风雪”的守护承诺，还是《等下次》里“留点遗憾才算完整故事”的成熟接纳，郑润泽并未沉溺于感伤，而是试图在裂痕中寻找重塑的可能。\n\n《旷野》最终完成的，是一场不失诗意的现实主义叙述。它不提供浮夸的青春颂歌，而是诚实地记录下在不确定世界中寻找锚点的细腻过程。郑润泽以这张专辑证明，Z世代的音乐叙事完全可以在流量逻辑之外，构建起具有文学密度和情感深度的“内在旷野”——那里风声清晰，疼痛真实，而每一次歌唱，本身已是穿越荒原的足音。","杨过":"这首歌是Vinz-T参加比赛前受伤期间的创作 \n代表着他当时向内寻求内心的过程 \n杨过是一种自嘲式的幽默 \n也是一种把自己的风格定位如自断一臂般投射入这个音乐市场中的决定","极乐鸟":"陨落和忤逆像流星……","楼顶":"太多人在楼顶\n还有人在楼顶\n没有人在楼顶","洗剪吹":"十年前我们站在潮流的最顶端,十年后的今天我们又回来了,2023杀马特不再低调","洛希极限·下":"物理上有个名词叫“洛希极限”，是指两个天体在固有距离的轨道运行，一旦超过了这个距离，潮汐力就会把较弱的那个天体撕碎，被撕碎的天体会变成星尘，渐渐地聚拢在另一个天体周围，变成围绕它运转的星环。 面对宿命的无力与勇气，像是一种冲动。这种冲动就像是大家都在种小麦，有人偏要退出来种玫瑰，要浪漫不要命，要你不要自己。 不能靠的太近，会粉碎。也不能太远，会脱离。 可极限的意义，在于粉碎也要接近。用整副身体，拉扯潮汐。用力撕裂，慢慢扯断，轻轻碾碎。 你看不清我，也听不见我，更触碰不了我。无法穿透时间的皱褶，我是我的我，不是你的我。 对于整张专辑，这是最好的注解。由“音乐制作全能一体机”YangYang全权打造的最新专辑《洛希极限·下》正式上线，歌曲起伏盘旋的旋律线条，架空了整个空旷宇宙世界中两颗“星”的不断拉扯的感情，托出一片杳渺而广漠的未知之境。这是两颗“星”的无法言说的爱，也会是你们把感情藏在心里的那种小心翼翼。听完它，今晚，都先别说话。","爱你但说不出口":"七月初刚发行单曲的Karencici，再接再厉迅速推出了第二首单曲「爱你但说不出口」。这首歌充满Y2K时代华语流行音乐的韵味，旋律朗朗上口，编曲融合了浓厚的R&B灵魂，展现了她独特的音乐风格。MV更是搭配了潮流且前卫的视觉效果，让人耳目一新。Karencici每次的创作都会让人更加期待她的下一个作品会带来什么样的惊喜。接下来，她将全心投入专辑制作，计划在今年底推出她的个人专辑。","王子":"1.乌云的对白\n‘对白’\n我的挚友宁宁，这首歌是写的他的故事，乌云的对白，这是想要换一种方式在你身边给你的陪伴。我们的故事已经被你打碎，我已经没有身份能在你的身边给你陪伴，我们好像丢掉了我们的初衷，我们好像丢掉了最单纯的那个我们，能不能让我变成乌云呢’我想陪着你’我也想你陪着我…我很想你。\n\n2.地铁冷饭\n‘重逢’\n2022年5月到2023年2月份我在广州过的很快乐，一份单纯的友谊和互相追求的喜好，我们相互理解、赏识、时间是度日如年的快，快的我还没好好总结出问题时间就让我们别离了。\n‘眼泪’\n充实的日子过完，冷淡来的太快了，我还没反应过来孤独感已经充斥着我很久了，有一天我哭了，我自拍发给你看我这么滑稽的样子，你跟我说你最近也差不多。\n‘掌声’\n没有掌声不敢回家去\n我知道你们和我一样\n\n3.习惯没有你\n‘期限’\n你对我的习惯也是有一个期限的吧\n‘不该’\n是不是我的原因才让你放下了我呢\n‘借口’\n今天开始我没有借口能在陪着你了\n\n4.甲乙丙丁\n‘轰轰烈烈 形同陌路’\n我们想要追求的一切，到现在我什么都只字不提，我们都假装对待感情游刃有余一转身发现我们都已经离对方远去。\n‘划不来’\n相册里的照片看的哭红眼睛，我们现在恋人未满，也不算是朋友。\n‘两人两清’\n最开始的我们是两情相悦对吗，现在的结局算是给我们彼此一个满意的交代吗，划不来。\n\n5.末日\n‘措辞’\n你形容我的词语是发自内心的吗，句句话直击我的心脏，我无法做到破镜重圆后又微笑的去面对你。‘山顶的落石’\n你的情绪正在崩塌，我应该为此而买单。\n‘天空在慢慢变色’\n雨水会打在我的脸上，断崖式的恋爱让我无法呼吸，我只希望你能快乐，因为你快乐我就会快乐，即使你不在我身边。\n\n6.背包\n‘你走后’\n留我一个人在这充满回忆的房间里，你把东西收拾的很干净，好像一切你都不在乎，什么你都可以不要，什么都可以不管。\n‘翻看’\n对你的思念，怎样能离你近一点，我还有什么方式能去回忆你，这个背包是你忘记带走的吗？2021年我背着这个包陪你走过无数的考场，你的准考证也在里面，是不是我觉得重要的东西在你都不值一提。\n‘本来’\n我们本来因该是可以让别人为我们投来羡慕的目光，这个世界的每一面应该是我跟你一起去探索，我们本来可以开开心心，我们本来可以寻欢作乐，我们本来可以夜夜笙歌。\n\n7.微风与你\n‘现在的我’\n我变了，变的爱无病呻吟，你认为的我是这样的对吗，不，现在的我不想再去说明了。\n‘旅行’\n我们之间的变化就像是一场无声无息的旅行，轰轰烈烈的开始，戛然而止的结束。\n\n8. 没什么大不了\n‘最近’\n最近我们的变化是朋友们一目了然的，我假装不下去，微笑不出来，寝不安席，食不甘味。\n‘变成’\n一颗流星划过我的世界，我没有把握住，现在我成功变成了我自己最讨厌的角色。\n‘没什么大不了’\n真的没什么大不了吗是没什么大不了，还是没什么，大不了。把我的眼泪落在我的歌词里面或这样能让你听见。\n\n9.后遗症\n‘我们的爱’\n我们的爱只是一种你给我留下的后遗症吧。\n‘墙’\n基础特别的不稳定，看到你对我的留言了，可能我就是一个会让所有人都失望的人吧。\n\n10.公主偏头痛\n‘脾气’\nbaby I don’t what let you go，别把背影留给我，即使思念太难捱，终点还是那片海，我选择为你留下，剪短了的长发，我会保护你玻璃心，做不会公转的卫星。\n封面设计：君小盒\n封面摄影：两元","玫瑰的花季":"胥睿带来全新重制的《玫瑰的花季》，这首歌由他亲自作词作曲，并倾情演绎。《玫瑰的花季》经过全新编曲后，再次绽放出别样的情感。伴随着窗外的淅沥小雨，轻轻哼唱出的旋律仿佛把听者带回那个遥远的雨天。一声“你最近如何？”在心底反复萦绕，雨滴打湿的不只是手心，还有那难以言说的回忆。就像在这玫瑰的季节里，思念悄然盛开，胥睿用他特有的温柔，唱出那份无声的怀念与无尽的感伤。","相机":"2025年，江辰第二张原创音乐专辑《相机》正式上线。\n它将唤醒我们记忆深处的底片，也为我们当下的人生留下一个聚焦的坐标。\n这是一份关于存在、关于记忆、关于过去与未来的‌声音档案‌。\n按下播放键，让音乐的波纹擦拭生活的滤镜。\n带我们穿越时间的，是影像、更是一段声音。‌\n\n01相机\n作词：江辰 作曲：江辰 编曲：Glow@BUG 吉他：Glow@BUG 贝斯：Glow@BUG 制作人：王朝 和声：宋辰 弦乐：国际首席爱乐乐团 混音：刘城函 \n02伞\n作词：江辰 作曲：江辰 编曲：Glow@BUG 吉他：Glow@BUG 贝斯：Glow@BUG 制作人：王朝 和声：宋辰 混音：刘城函 \n\n03花火\n作词：江辰 作曲：江辰 编曲：Glow@BUG 吉他：Glow@BUG 贝斯：Glow@BUG 制作人：王朝 和声：宋辰 弦乐：国际首席爱乐乐团 混音：刘城函\n\n04当我想起Ta \n作词：江辰 作曲：江辰 编曲：Glow@BUG 吉他：Glow@BUG 贝斯：Glow@BUG\n制作人：王朝 和声：宋辰 混音：刘城函\n\n05过了今天我就不喜欢你了\n作词：江辰 作曲：江辰 编曲：Glow@BUG 吉他：徐小一 贝斯：徐小一 制作人：王朝 和声：宋辰/白荼 混音：刘城函 \n\n06合适\n作词：江辰 作曲：江辰 编曲：Glow@BUG 吉他：Glow@BUG 贝斯：Glow@BUG 制作人：王朝 和声：宋辰 混音：刘城函\n\n07love7\n作词：江辰 作曲：江辰 编曲：Glow@BUG 制作人：王朝 和声：宋辰 混音：付梽豪 \n\n08狐\n作词：江辰 作曲：江辰 编曲：Glow@BUG 制作人：王朝 和声：宋辰 二胡：王新迪 人声特邀：李沫非 混音：刘城函 \n\n出品公司：天津幻梦科技有限公司\n出品厂牌：幻梦音乐/BUGMusic\n出品人：周君/王朝\n制作人：王朝\n美工：画雪末\n\n母带工程师：刘城函","祝你爱我到天荒地老":"网易云音乐特别企划“星辰集”第七弹——\n颜人中 x VaVa 甜蜜跨界，打造俏皮情歌《祝你爱我到天荒地老》\n\n这是“爱唱歌的大男孩”颜人中继《晚安》之后的第二支个人单曲。与以往的伤感芭乐风不同，这首小情歌节奏轻快，更是人中首次在歌曲中尝试说唱合作，邀请国内实力说唱歌手VaVa倾情演绎，令这小小的点缀演变为让人惊喜的互动，祝你一不小心就掉进他们的温柔~\n\n“老想给你最甜蜜的眼神，不想假装矜持错过缘分。”相思中的纠结小情绪，都可能大脑自动被编织为动人情话。若多一份心思，便可以将它写进一首“藏头”歌——就像这首歌藏着的小秘密，你发现了吗？\n\n词：邹念慈 / 颜人中 /毛衍七VaVa\n曲：邹念慈\n\n-\n\n“星辰集”中所收录的歌曲，是来自石头计划词曲大赛中的获奖词曲作品，由金牌制作团队编曲制作后，邀请实力音乐人全新演绎。合集中每首作品都经过匠心打磨，宛若一颗又一颗闪耀着光芒的星辰，点亮我们的音乐宇宙。\n“它们宛若星辰一般永远散射着清辉，普照着终将消逝的黑夜。”","神经志":"THE JOURNAL \n\n \n\n一幕之隔 丨 年度新人 - 丁世光 Dean Ting\n\n \n\n首 张 大 碟「神经志」丨全心打造十首佳作 × 每一首都好听\n\n◆2017.12.25全球发行 丨Debut Album「The Journal」丨2017作品\n\n \n\n#被追逐着的潮流？\n\n#逆道而行的潮流？\n\n \n\n心酸丨Catherine丨宠儿丨肋骨丨亲爱的树洞丨不枉丨你们的爱\n\n我已经敢想你丨最美的时光丨爱情是圆的丨嘿哥们 丨 爱来过 …\n\n \n\n如果你没听说过“丁世光”，那上面的歌曲一定让听华语流行音乐的你在不经意间和他产生了某种关联。关于音乐，他扮演好每一个角色，除了以优质创作打动我们的作曲人属性，距离听众“一幕之隔”的丁世光此番开启全新唱作人身份。\n\n \n\n \n\n \n\n \n\n \n\n \n\n未来是什么样子？答案就在过去 — 抵御时代感侵蚀的传唱之作\n\n \n\n时代氛围引导的“潮流”，所谓新鲜感层出不穷，令我们疲于追逐。\n\n“潮流”俨然已成为常态，而使多数人麻木，暴露自己面对时间洪荒的无力与病态。可，你有勇气喊停吗？\n\n或许，太旺盛的创作力让丁世光对潮流的感知与众不同；\n\n又或许，音乐根本从未有过“潮流”，无论身处何地，身处何时，随着歌曲的铺陈，会笑，会流泪，会被带进过往的记忆，却又坚定的愿为未来前行，旋律与歌词的交融，内在与外在的对抗，在情绪流窜之间，你一定无暇思考这首令人深陷于此的音乐属于哪个时代。\n\n是的，这首歌属于正在听的你。\n\n \n\n丁世光_2017作品「神经志」\n\n \n\n丁世光从生活细节中寻找灵感的养分，在长久以来不断创作的过程中体味生命。有别于时下众人所追求的“距离感”，丁世光用一个个真实纯粹的故事，一个个诚恳用心的音符，触动着听众每一根神经，唤起人们心中对真情的共鸣。\n\n \n\n「神经志」，专辑主题的由来一如丁世光所说“人的性格有外向、内向之别，人对这个世界主要的探索方向，向外扩张影响力或是向内认知自己”，丁世光选择试着向内认知自己，探索向内的那个世界，这看似对于创作者最平常不过的步骤，却被更进一步的刻画。这也解释了专辑名“神经志”中“志”字的缘由，丁世光将内在探寻的过程以日志的形式记录下来，是用音乐作为载体的一次探寻自我内在旅程的随行记录。\n\n \n\n「神经志」分为各自独立又互相关联的五个篇章，无论是“夜与日”对红衣女生的追寻；“感今怀昔”对成长中摩擦与刺痛的思考；幻想自己是“古今中外”不同角色的视角；“黑色幽默”的方式对不同时期的情感抒发；又或者面对离去和圆满时的“悲欢离合”，丁世光在找寻爱的路上将不同故事的喜怒哀乐记录下来。紧握生活中的日常感，诠释内心的喜怒与哀乐，矛盾与释然。一路以来挑战内在神经的细枝末节。\n\n \n\n歌词中提出100问号，持续发问，替无暇思考的我们提出一个个时常出现的问题审视自我，从对爱在何处的迷惑开始，到以圆满的结果收尾。强调章节之间的内在联系，塑造了一张时下少有的完整概念专辑。\n\n \n\n丁世光以最自在的姿态在最恰到好处的时间完成这张专辑的制作。雕琢旋律与文字的表达，真诚地表述一个个不同时空，不同地点，不同情绪的故事。专辑所有的音乐设计都是为了讲述故事与情感表达。极富制作与创作经验的丁世光，运用富有记忆度的嗓音和声线，将复古的色彩和情绪的细腻度拿捏的恰到好处。演唱语气与作曲的融合，一气呵成，浑然一体。在录音的过程中，声音与器乐的安排与录制，一遍遍的自我否定，一遍一遍的尝试与检讨，希望能唤醒人们心中对真情对共鸣，对好听的认知。「神经志」不追逐时下的潮流，而是致敬90s的音乐形态，以返璞归真的方式掀起华语音乐新浪潮。\n\n \n\n#音乐世界里没有法度，\n\n#这个阵营中也没有少数服从多数。\n\n \n\n月球唱片Retro Records首张大碟 - 丁世光 「神经志」\n\n \n\n「神经志」集结世界各地以及中国两岸三地艺术家的演奏。不同民族，不同性格，不同气味，截然不同的艺术家们将各自的喜好、审美用乐器的演奏揉进每一首歌里，与丁世光共同建立一个全新的音乐世界。\n\n专辑制作阵容包括音乐制作人-程振兴；联合创作、制作了整张专辑的新锐音乐人-叶喜儿；Project Ace乐队的灵魂-贝斯手李吉吉；制作人、吉他演奏家-谷粟；金曲奖提名混音师-赵靖等。\n\n \n\n更有多位格莱美获奖音乐人跨刀助阵：洛杉矶鼓手Tamir Barzilay；格莱美获奖制作人、天才吉他手Jairus Mozee，键盘手Ron Avant和鼓手David “Dae Dae” Haddon；保加利亚指挥家、小提琴手同时也是摇滚吉他手的全能制作人Nikolo Kotzev，他与Sofia Session Orchestra联手奉献了精彩恢弘的弦乐演奏。不得不提的还有制造过相当多经典R&B唱片的洛杉矶母带工程大师-Gene “The Machine” Grimaldi 与他的Oasis Mastering。\n\n \n\n此外还有合作多年的死党填词人李双周，诗人、唱作人-许含光，都各自送出力作。让整张专辑从文字上简洁精致又耐人寻味。\n\n \n\n视觉部分请到了独立摄影师竹十口、视觉艺术家周禹颉、服装造型师Kimi，将音乐与视觉的关联性最大化实现，竭力完成音乐视觉的叙述。\n\n \n\n \n\n \n\nChapter I夜与日：\n\n01.INTRO：STEP IN TO THE PARTY\n\n编曲：丁世光\n\n敲开那扇门，进入了那个派对…\n\n \n\n02.【爱在什么地方都有】LOVE IS EVERYWHERE 词/曲：丁世光 编曲：丁世光/程振兴\n\n \n\n「爱在什么地方？」 孤独的灵魂想在灯红酒绿中找爱，满是温柔、甜蜜，我觉得很开心。\n\n“爱在什么地方都有”，但在人群中，我其实并不知道爱究竟在哪里。\n\n \n\n03.【神探】THE DETECTIVE\n\n   作曲：丁世光 作词：叶喜儿/丁世光/李双周\n\n \n\n「你在哪里？」\n\n 神探是精神的探索，也是自以为能够找到爱情的侦探。【神经志】与他有关。\n\n「爱在什么地方都有」的宿醉之后用尽所有方法去寻找模糊记忆中那个红衣女生，\n\n却越来越怀疑那个她真的存在吗？\n\n \n\n \n\n08.INTERLUDE: THE GIRL IN RED\n\n编曲Arranger：丁世光\n\n原来昨晚的那个你并不是我梦到的而已。\n\n \n\n \n\nChapter II感今怀昔：\n\n04.【Simon】     作曲：丁世光 作词：许含光/丁世光\n\n \n\n「还能按照我们原来的期待去证明我们的未来吗？」     梦想随着成长慢慢好像被抛到了身后，我不想麻木，Simon，你还没有放弃吧？\n\n \n\n \n\n \n\n \n\n05.【如果我们当时一起会怎么样】IF\n\n作曲：丁世光 作词：叶喜儿/丁世光\n\n \n\n「如果我们当时一起会怎么样？是否能找到比对方更好的人呢？」\n\n初恋的爱人啊，如果当时的我们一起走到现在会是怎样？   “校服是我和她穿过唯一的情侣装，毕业照是我和她唯一的合影。”\n\n \n\nChapter III – 古今中外\n\n \n\n06.【小师妹】LOVE TRIANGLE\n\n词/曲：丁世光\n\n \n\n「莫非你真的要逼我说？」\n\n  我最终也没有对你说，其实对你而言，我就是那个令狐冲。\n\n \n\n07.【E.T.】\n\n作曲：丁世光 作词：李双周\n\n \n\n「莫非你真的来自外星球？」\n\n变了心的情人，相对却再也无言，仿佛似有着跨物种的隔阂。\n\n \n\nChapter IV – 黑色幽默\n\n \n\n09.【聪明不聪明】NERDO\n\n作曲：丁世光 作词：叶喜儿/丁世光\n\n \n\n「OH 聪明不聪明？」\n\n要变得多么聪明，才能让你明白我对你的爱。\n\n \n\n10.【一口】THE DAY YOU LEFT ME\n\n词/曲：丁世光\n\n \n\n「只是前一天夜里，晚安的时候，怎么忘了抱你？」\n\n你悄悄的在抽屉里留下一封信就走了，曾经的两口子如今只剩下了一口。\n\n \n\n \n\nChapter V – 悲欢离合\n\n \n\n11.【不散的筵席】I MISS YOU\n\n词/曲：丁世光\n\n \n\n「我怎么能忘记你？」     好怕有一天我会不记得你的样子。所以我会很努力的把你留在我的心中。\n\n天下有不散的筵席，它就在我们的心里。\n\n \n\n \n\n12.【永恒的主题】A SONG FOR NATHAN’S WEDDING\n\n词/曲：丁世光\n\n \n\n「什么魔力？什么原因？什么机率？人群那么拥挤，我却只爱你。」\n\n今天她就要成为他的新娘，爱才是永恒的主题。\n\n \n\n \n\n \n\n \n\n问题还没结束?只是，除了专辑歌词内出现的100个“？”，\n\n我们还可以继续对这个世界探索下去吗?就像那位“神经质”一样。\n\n \n\n丁世光_2017作品 ////////////","秘密基地":"这张专辑的主题是围绕在一个二十岁年轻人的心情，所以大家将会听到比上一张更露骨，更前卫的专辑曲风。\n 张震岳最新专辑《秘密基地》强烈的速度、迷幻的青春、爱情至上、坦白直接，纯粹的年轻，充满乐趣 、充满想像、充分拥有自我的音乐，像呼吸一般的自然，那是一种会让你 自然High的音乐。\n 听张震岳的音乐，其实不须要深层的思考，而是一种瞬间的理解，如果你 跟他一样年轻。当你听见张震岳，会发现你的影子，也许正在街头游荡， 也许正在家中看无聊电视，也许正在唱KTV，也许跟着朋友在某个角落厮 混、也许正抱着枕头大睡，也许正跟身旁恋人热情拥吻。那是行进中的青春。\n或许\"大人\"们认为年轻人很难理解、到处充满秘密，可是对年轻人来说， 这是再简单不过的事，不需要沟通彼此就很了的状况。如何看待爱情、看 待朋友、看待金钱、看待一切....这不是什么秘密，可是对来\"大人\"们来 说，这是他们一直想突破的代沟问题。在这张专辑里，我们可以分享新世 代想法。\n与以往的专辑不同，张震岳在此张专辑中一举露出桀骜不驯的本性，不但大搞Band Sound，还说脏话比中指露屁屁喝酒抽烟荤素不忌，正式成为一个让长辈头疼，儿女拥戴的青城派摇滚小霸王。《秘密基地》大致延续《这个下午很无聊》“兵分两路”的概念，一路宣泄忿怒的中快板摇滚，一路旋律不避俗美得标志K歌。音乐语汇绝不晦涩，编曲演奏绝不花俏，整体来说跟后来风起云涌、的R&B、Hip-Hop/Rap…“黑”或“仿黑”艺人，还是两挂人。张震岳不是那种真假音能千回百转的唱将，但形象贴切、辨识度又佳的音色，配上口气“直白”到人人在KTV可敌的唱法，让他的慢歌好些年成为票房保证。","粉桃A":"可能在我印象里我只是一个打篮球的体育生，但是在2018年，大二时的我偶然接触到了说唱和旋律，当试着写一些属于自己的旋律和歌词的时候，发现自己还可以写出来让身边人都喜欢的东西，我找到了比篮球更让我上瘾的东西，我经常性的在麦克风电脑前一坐就七八个小时，到现在已经四年了，我也24岁了，音乐也变成熟了一些，《粉桃A》这张专辑是我人生中第一张专辑，可能相对于顶尖的歌手来说做的有些许瑕疵，但是我这张词曲混音编曲都是由我自己的想法来创作，希望能给你们一次A味十足的听觉享受！ 《猜不透》feat.刘思达 《HUu》feat.王梓琪 outtawave 《猜》solo 《旧欢新爱》feat.piggy小著 《雨越下越难听》solo","细嚼慢咽":"我总爱细嚼慢咽\n在夜里不断缠绵","终于了解自由":"如果雨之后，不再被寂寞捆绑\n这次…终于了解自由\n \n \n \n首张专辑《学着爱》写下破亿纪录\n第二张《你，好不好? 》坐拥12个音乐榜单冠军\n第三张创作专辑《如果雨之后》再度成为亚洲各大音乐平台常胜军，\n95后亚洲创作小天王/明星制作人 Eric周兴哲\n \n突破自我 / 2019全新概念Digit EP\n《终于了解自由/Freedom》\n2019/01/10 引颈期盼 终于现声\n \n Eric周兴哲首张专辑《学着爱》就创下华语音乐史上最年轻破亿点阅的现象级歌手，第二张专辑《你，好不好? 》即将再度达成破亿纪录，并坐拥12个音乐榜单冠军，第三张创作专辑《如果雨之后》掀起话题热度、再度成为亚洲各大音乐平台常胜军，之后无论是最快达成百人到万人的This is love、22Plus亚洲巡回演唱会、中韩合作音乐实境节目《潮音战纪》、以及青春文学掌门人-饶雪漫老师监制、首次担纲男主角“林南一”引起小奶狗旋风的《小妖的金色城堡》，皆可看到Eric的音乐国度不断扩张，同时也为A-Lin、王博文(小白)、NINE PERCENT/林彦俊、伍嘉成(小伍)、张阳阳..等知名歌手制作写歌，展现更多创作企图! \n 继专辑《如果雨之后》Eric周兴哲与国际制作人Freddy Haggstam再次合作，带来睽违已久的全新概念Digit EP《终于了解自由》，展现更加成熟的创作能量，不仅大胆尝试华语乐坛少有的英文EDM、必定让歌迷惊艳的抒情R&B，也带来了催泪动人、大家期盼已久的周氏情歌，藉由『终于了解自由』感受到过去与现在的情感时态，也代表Eric周兴哲一路走来的创作历程，从12岁独自赴美留学，受到欧美流行音乐熏陶的[Eric]，以及自小听着众多华语音乐长大的[周兴哲]两者融合并存的姿态，再由《以后别做朋友》的情歌王子，到如今情歌、EDM、R&B…多元创作能量的新世代亚洲创作小天王，Eric曾说『音乐会自己说话』，在他的音乐国度里不会永远只有单一语言，希望能将更多元的音乐类型带进华语音乐中，《终于了解自由》Digit EP就是展现自我音乐态度的定锚之作!!\n \n------------------------------------\n \n开门见山 首波主打\n2018年末惊艳之作 \n写下华流EDM新纪元 / Nobody But Me\n \n \n \n \n \n \n \n \n远赴英国朝圣音乐圣地!! 无时差跨国连续工作\nHi – Organic X Freddy Haggstam X周兴哲 视听双享 惊艳之作!!\n知名国际制作人Freddy Haggstam与Eric周兴哲再次一同打造这首令人无法抗拒的全新EDM英文单曲，除了听见Eric独树一格的真假音唱腔，旋律穿透层层节拍铺陈，将这些日子的成长积累成旋律，创作出愈趋成熟的音乐造诣，也成就了这首睽违许久、带着情感骚动的《Nobody But Me》。视觉影像上邀请荣获英国伦敦国际奖、英国 OneDotZero、德国红点设计奖、国际亚太广告节、戛纳广告节金狮奖…等众多奖项肯定的Hi - Organic有机像素拍摄，为求体现Eric的感情与音乐历程，导演将一位男孩成长男人、对爱懵懂到为爱迷惘的过程，谱成自由三部曲系列MV，一同见证演技X音乐实力大爆发的Eric周兴哲，此外还砸下百万重金远赴音乐圣地-英国取景，全程采电影规格执行，拍摄过程十分繁重，所以抵达后就如同小蜜蜂般开始工作，又累又想睡的Eric只好自嘲首次达成无时差工作成就!\n \n \n \n \n见证Eric周兴哲 戏魂爆发!! \n醉倒街头失温痉挛 裸身拍摄床戏拍摄\n之前在微博造成讨论话题的网剧《小妖的金色城堡》，不仅让更多人看见Eric的暖男&小奶狗特质，长期拍摄的演技磨练也让Eric戏魂爆发，就算穿着单薄衣物在8度的伦敦卖醉街头、冷到失温痉挛还是坚持演出，专业态度让当地工作人员大叹佩服，导演还大手笔商借伦敦地铁，以及近百年的英国古迹老屋内拍摄，更与长相酷似安海瑟威的外籍性感女模Yahmina在床上拍亲密戏，女方只穿一条内裤不吝露出姣好身材，Eric也首次镜头前打赤膊献出「裸戏」初体验，任由女方手指在他背部游移！他笑说：「房间里有10个人盯着我们看，感觉好害羞！」至于在床上发生了甚么事让Eric害羞不已，就快看MV解答吧。\n \nNobody But Me、怎么了、终于了解自由 打造《自由三部曲》MV系列 \n音乐X视觉的全新旅程 看见他的成长与感动\nHi - Organic导演用自己独特的视角赋予了歌曲另一种解读， Eric本位饰演初到英国的留学生，在地铁邂逅带着叛逆气息的女主角， 原本气质个性、生活环境都截然不同的两人，却在某个眼神互动中，开始有了交集，也让两人的关系从此变得微妙起来...... 三部曲故事描述了在爱情里改变自我趋于彼此融合，是走向毁灭开端或是成为密不可分的伴侣?! 也希望藉由首章的『Nobody But Me』MV，让观众有更多空间了解Eric即将展开的全新旅程，见证他的成长与感动!\n \n------------------------------------\n \n一段感情的道别，不一定要声嘶力竭\n给一路陪伴的你，不一样的R&B惊艳之作 / 怎么了\n \n \n \n \n \n \n \n \n \n 展现别与以往的创作广度\n 浓厚情感律动里 暗藏Eric独有孤独叹息\n 在Nobody But Me的情感骚动后，接着带来 Eric较少有的节奏R&B单曲，展现他的音乐广度、听见更多的可能性；按下播放键，随着前奏钢琴与弦乐扬起，沉浸于Eric擅长的抒情节奏中，渐渐了解温柔歌声底下的感伤，配合再贴切不过的 我不会说 / 你不会懂 / 请别可怜我 的歌词意象，在浓厚的情感律动与沉稳踏实的旋律里，暗藏着Eric歌曲独有的孤独感，R&B风格与以往的抒情创作相比别有风味，对于一路陪伴的歌迷来说更是惊艳，最后副歌犹如吐出对爱情的最终叹息，不得不去注意并好好记住他的声音，也为下首EP同名单曲“终于了解自由”铺出了情感前导。\n \n 跨国团队远赴有着世界尽头之称「七姐妹崖」取景拍摄\n 无网络讯号让Eric笑说真的是“世界尽头”无误 \n 除了远赴英国有着“世界尽头之称”的「七姐妹崖」取景拍摄，还找来了当地知名空拍团队，出动百万无人机拍摄，透过镜头看见绝美的白色断崖，以及连绵不绝的海岸线壮阔景观让工作人员啧啧称奇，偏僻无网络讯号的乡间也让Eric笑说这里真的是“世界的尽头”，当凶猛海风吹袭而来，拍摄对嘴时常常距离悬崖只有一步之遥，Eric每一个动作都让导演捏把冷汗、担心不已，直呼这支MV应该不会是最后一支吧!? 作为自由三部曲MV的次章，延续Nobody But Me的剧情，藉由「七姐妹崖」的壮阔景色呈现宛如身处世界尽头的心情，回忆画面在过去与现在间不停交错，带出暗藏旋律内的孤独感，一同经历这段情感的喜怒哀乐，诠释为爱改变所留下的遗憾脚注… \n \n------------------------------------\n \n爱情在摧毁自己的同时，也成全了自己。\n这次…终于了解自由\nEP同名抒情主打 / 终于了解自由\n \n \n \n \n \n \n \n \n \n \n 以为爱情可以让人成长\n 然而制造更多迷惘的，却偏偏是爱\n Eric周兴哲于过去的三张专辑中已显出他的创作才华，《以后别做朋友》、《你，好不好?》、《如果雨之后》总能满足耳虫(Earworm)渴望，停留在听众的声音记忆里，而这首大家期盼已久的周式抒情情歌《终于了解自由》，在作词、作曲、音乐制作上几乎一手包办、带点小调作曲的飘逸灵气、情感至深的悠扬琴声，同时也是潮音战纪夺冠歌曲之一，不过为了给大家更多惊喜，Eric决定重新制作、再次回手打磨许久，绝对不失大家对他的期待!!\n \n------------------------------------\n \n以纯粹姿态面对内心情感\n周式招牌抒情曲 满足你的耳虫期待!\n2019开春唯一抒情主打 / 至少我还记得\n \n \n 当遗憾在爱情刻下无解问题\n 或许失去才是永恒的拥有\n 感情象是一本有着许多遗憾短篇的故事书，透过Eric的歌声、吴易纬老师的作词，跟着钢琴郁郁节奏，搭配歌词/你敢不敢再对我说一次/永远爱着我，宛如看见遗憾在爱情里刻下的无解问题，唱出了爱情让我们勇敢，却也让我们不够勇敢的遗憾，感受回忆涌上心头的冲击；情歌有很多形式，但是当Eric唱出失去的执念时，或许再多形式也就不那么重要，如果有天回头想起拥抱的炙热、重新面对离别后的再见，也就证明失去才是永恒的拥有。\n \n------------------------------------\n \n抒情混搭电子&Trap元素 \n再次竖立华语EDM创作里程碑 \n2019全新英文EDM单曲 / Old Days","给时间一点时间":"你的大表哥曲甲 携全新单曲《给时间一点时间》惊艳而归。该歌曲由唱作人杜宣达作词谱曲，由其挚友欧几制作。缓缓的钢琴声引出了哀愁的歌声，在向我们缓缓倾诉着旧恋人回不去的从前—失去了为何还是想念，苦涩中不禁回想画面。翻过的相片，飘雪的晴天，给时间一点时间，也许都会好一点，也许慢慢就能够走远……","绝对收藏":"這張《Sing陳小春》出道十周年紀念新歌精選輯CD+VCD，收錄了五首國粵語新歌、10首嚴選經典金曲、一首金曲組曲和六首百萬製作MV。16首「失戀達人」、「穴居男」、「電車男」、「捷運男」、「公車男」、永遠追不到女友的「悲情男」主題歌，由苦命男小春為你一次過唱出「失戀達人四部曲」！","蓝月亮":"蓝色月，\n不染尘埃。\n随机又稳定，\n这便是爱。\n但我搞不清楚，\n我搞不清…","讴歌":"你素随？","说":"专辑简介：\n华语乐坛最具代表性的00后唱作人刘思鉴与第35届金曲奖最佳华语女歌手孙盛希 带来全新合作单曲《说》\n\n如果“说”\n爱情其实是比赛谁先沦陷\n那么\n擦肩而过又算不算“缘”？\n\n爱是温柔的围城，动心者先缴械。无法承受的情感重量，亲密关系中的无形暴力，我们是否真的能挣脱卑贱与疯癫，和自己对话，和对方交心；\n\n简单的吉他渐进，而后转为钢琴弦乐开始交织，仿佛体现了在爱与被爱中寻找答案的挣扎过程；两位艺术家如同谈话问答式的演唱，转为副歌的一唱一和，一方面呈现了绝佳的听感盛宴，一方面也是引导听众站在男女两个角度对于爱情的思考\n\n我们不在同一时空，却因同一段旋律，短暂地共享了灵魂的波长。当耳机里的声音与心跳重叠，当某句歌词恰好击中记忆的暗涌——这就是“说”的意义，这也是「灵魂共振」的内核。\n\n「灵魂共振」Part1，感谢聆听","输入法打可爱按第五":"被催了好久，一直在持续写歌，但却一直没有时间能做自己的歌。在新的一岁，送自己一份礼物，也是一个新的阐释与开始。 说实在，写这首歌当时确实也是因为工作任务。我以前也写歌，你们退出这个页面去看我很多年前年少轻狂写的歌，那些都是根据当时不成熟的心境写的。每次翻出来听，我还是很感动，但好像只能感动自己。虽然仅仅过了两三年，但这短短的时间里，我也经历和成长了许多，心态也和以前大不相同了。这也是我转变写歌风格的原因。也正是有了这次契机，可以让新的我重新呈现给大家。写歌不再是停留在个人层面，音乐的力量是很强大的，她除了能感动创作者本人的同时，还能感动大家，治愈更多的人，拥有才华应该把她的美好快乐温暖分享给更多的人。 封面有画两个小人。有一个跟我之前长发时发型很像的小人，拿着个补过的爱心气球。很多人的感情就像歌里写的那样【我从刚认识你，慢慢变得成熟】，在相遇相伴的途中，从任性的男孩变得成熟，经历了磕磕绊绊和磨合，又一次次鼓起勇气把爱再次缝缝补补。直到一起看过无数次太阳落下之后，还能够说出【Please be my bride tonight】这样的话，还能够愿意把一片彩虹作为礼物送给对方。 而歌里一直在讨论的【这就是爱】也不只是陪伴我们看日落的爱人，还有一起陪熬过无数大夜, 一起努力的伙伴们。我们也从相遇，成长，到成熟。我们看过风浪，流过汗水，扛过担子，也有过分分合合。直到我们看过无数次凌晨四点的录音棚，还能够说出【Please be my side】这样的话，才能真正做到【Please be my friend for life】。 追溯起来，写这首歌的时候，还是冬天，那个时候我还是短发。在夏天的时候，它走上了舞台，被大家关注，那个时候工作太忙，我的头发都长长了。终于到了秋天，也在我28岁的第一天，我自己将这首歌完整的版本重新演绎一遍，我把头发也再次剪短了。一转眼天也渐渐冷了，希望这首治愈我那个寒冬的歌，也能温暖大家。","那栋楼":"“一定是你的笑容太过甜蜜，触动了钢筋水泥，都带着暖意”都说情人眼里出西施，当你爱上一个人，爱屋及乌的心情会让你觉得和她有关的一切都是美丽的。连她住的那栋楼房看起来都与众不同。暖男齐晨继《咱们结婚吧》之后应歌迷呼唤推出又一力作《那栋楼》，纯净温暖的声线，略带磁性的嗓音，轻快唯美的唱腔，在这个冬天，温暖你的耳朵，温暖你的心房。","雨下一整夜":"惯性定律是一则物理定理：任何物体都保持匀速直线运动或静止状态，直到外力迫使它改变。有学者将其沿用至心理层面，总结为：人一旦形成某种思维定势，便会呈现出惯性状态，会顺着过去的习惯思考、规划、行动。\n\n当暖色调的“心动”遇上冷色调的“惯性定律”，爱情——这一包罗万象的人类情感以独特的方式被解读：心动，不过是一种天分与习惯；去爱、去痛、去拥抱、去放手、去恣意放纵、去克制退让，不过都是惯性使然。\n\n多组说唱歌手从不同的视角出发，将Hip-Hop强烈的鼓点，掺入浪漫、酸涩、柔软、缠绵的抒情旋律，进行着关于心动的多维表达；他们以不尽相同的恋爱人格，书写专属的心动惯性定律，捏合拼凑出爱情多元繁杂的模样。\n\n希望透过这支企划，我们都能触碰到心动的本质与脉络；\n希望在一次次心动过后，我们终能看清爱与被爱的自己。\n\n说唱音乐企划「心动惯性定律」\nVOL.01 《雨下一整夜》——ICE杨长青 \n第一则定律「惯性的偏执与迷恋，在“雨”中自食其果」\n失落的冰化为水，降下连绵不绝的雨，滴落眼眶凝结为闪烁的泪。ICE以标志性腔调贴合简洁的beat，勾勒从“心动”到“迷恋”到“偏执”的情感轮廓，再涂抹上迷蒙昏暗的夜色，吞没所有的歇斯底里与无可奈何。","雨天（你能体谅我有雨天）":"谁能体谅 我有雨天","面具ARIA":"就像混蛋一样都推到我身上吧\n与叶子分离的玫瑰无法修复你我\n看清楚了世界却要用钱买睡眠\n为什么会变虚伪在我得到了之后","飞船失事":"“地球如往常自转24h，一旦离开了耀眼的恒星，偏离既定轨道后的飞行，便不知何年何月。”\n\n时间轴进入2022年，Tizzy T载着最新单曲出发，《飞船失事》今日搭乘幻想完整释出。\n\n随着众多浪漫乐句流淌，在轻快旋律和缱绻氛围共同营造下，开启一场充盈绮丽幻想的冒险。Tizzy T向你发出心形信号，带你启动飞行器，深入茫茫宇宙，找寻爱的形状。\n\n“绕着你旋转，如同宇宙的永恒规律”\n\n遥远的银河系熠熠闪耀，既迷人又危险，星际驾驶充满意外，更像是飞船事故地，与之产生共性的是当下爱情的某种状态，两条故事线刚好重叠，《飞船失事》仅仅歌名足以让人浮想联翩。\n\n在Tizzy T的脑海中，对宇宙的幻想依然留存，延续过往对亲密情感的创作探索，连接都市气息的缠绵情愫，注入这首《飞船失事》中。\n\n概念表达上，新单曲选择「飞船」这一飞行载体，寄存感性善变的灵感巧思。在《飞船失事》的虚拟空间里，Tizzy T化身爱的迷失者，心甘情愿陷落感情黑洞，这一种无法自拔的失控感，突如其来，不断下坠，不顾理智。单曲以歌词刻画着都市男女的痴情心路，处处呈现天马行空的浪漫表达，好比「当我看着你的时候 眼睛里是整片银河」。\n\n细细聆听，置身于这道明暗交替的旋律线，跳动的心随之起伏，正如Tizzy T唱到「真正的爱 是你不会奢求任何回报」，彻底流露对爱的无界限接纳与改变，为现代都市爱情激发出真切热烈的阐述和联想。\n\n“找寻爱的存在，源自人类的宿命”\n\n伴随舒缓柔情的编曲线，牵扯出爱情最不羁的模样，Tizzy T以极为擅长的流畅叙事表达，挥洒自如描绘星际冒险景象，带你坠入浪漫无边的恋爱航行。\n\n深入体会Tizzy T建构的平行宇宙，温柔仿佛触手可见，这份温度源于最珍贵的情感，也是每个人内心深处的渴求，只要找到爱的所在，似乎就能拥有匹敌一切的能量，那些「我穿越银河系只为了能找到你」，「我跨越了四季只为了能找到你」都是最温柔有力的印证。\n\n简洁直给的情感，往往最触动人心，把握住这份真实，始终是Tizzy T的创作要义，用他的话来说即为「出于纯粹，源自热爱」。\n\n在生活与工作内外，坦白面对是Tizzy T更为习惯的姿势，如同这首新单曲，将爱情的无限想象，毫无保留交给了音乐语言传递。\n\n因爱生长，无所畏惧，在这场爱情命题的宇宙冒险奇遇中，Tizzy T表示已经准备好防御机制，即使前路弥漫未知危险，也会用一首《飞船失事》的时间，陪你度过新一轮的地球公转周期。","黑马王子":"中国说唱代表人物、Higher Brothers团队领袖马思唯于2月28日发布全新专辑《黑马王子》，这是他首次以个人solo形式发布的第一张正式专辑。 这张以母语中文创作的专辑，历时6个月，横跨成都，纽约，洛杉矶，记录了他6年说唱生涯摸爬滚打的奋斗史。不是每一个人生来就是白马王子，透过这张专辑马思唯将向世人展现一个截然不同的Prince Charming, 一个白手起家，不畏任何艰难险阻，一步一步向梦想的顶端逼近的黑马王子。黑马王子可以是热血的，可以是浪漫的， 同时也是叛逆的。在这张专辑中，马思唯回到初心，回到音乐，正是以这份真诚才能给听者最真挚的共鸣——上天或许没有赐于你白马王子的光环，但你依然可以通过自己的努力，实现梦想，成为那匹最让人惊艳的黑马。就像他在《天生我材必有用》中唱的那样，“掌声献给还在奋斗中的你”，这张专辑献给所有像马思唯一样出身平凡却奋斗不止的年轻人们，献给所有把命运掌握在自己手里的“黑马王子”们，这个世界，也必将属于你们。\n\n接下来黑马王子会带给大家什么样的惊喜，让我们拭目以待。"};
const ALBUM_TIME = {"太平盛世":1106236800000,"敏感小孩":1723737600000,"所以你睡了没":1589883016670,"独立日":1136908800000,"陪着你走":1502294400000,"初遇":1553788800000,"坦白":1640880000000,"我们在中场相遇":1527696000007,"想你就写信":1713456000000,"你的目光 (The Way You Felt)":1623340800000,"情感问题":1709654400000,"请和这样的我恋爱吧":1753804800000,"UDG FRESHMAN 2026 SHOW":1791648000000,"花季王朝":1122480000000,"2006王力宏盖世英雄Live Concert演唱会全纪录":1154880000000,"静":1796918400000,"再见":1120752000000,"秘密基地":913305600000,"OK":1183651200000,"梦想家 The Dreamer":1729180800000,"黑色柳丁":1028822400000,"Ultrasound 乐之路 1997-2003":1060272000000,"不如不见面":1528243200000,"天兵":1453910400000,"黑马王子":1582819200000,"Humble Swag GT Mixtape":1657382400000,"爱不单行":1646409600000,"第57次取消发送":1739116800000,"世界":1325347200000,"一直很安静":1681747200000,"雨爱":1262275200000,"珍珠":1707494400000,"从此以后":1699200000000,"Leave Me Alone":1609344000000,"WMXGHZYSQN":1684512000000,"新鸳鸯蝴蝶梦":728496000000,"微微":1250524800000,"Aurora":1713196800000,"再次爱上你":1649260800000,"胎记":1651248000000,"梦游计":1341936000000,"The Soulboy Collection":1385395200000,"拜托拜托":1739376000000,"Bicameral Mind":1553184000000,"DOUGHNUT":1621440000000,"南风":1700323200000,"公路商店（issue）":1696262400000,"情话":1500467034943,"1903室":1703088000000,"漩涡":1671292800000,"收藏":1606060800000,"Do something":1628431775182,"Almost Perfect":1494777600000,"巴陵戏":1723132800000,"告白":1672675200000,"戒断反应":1689177600000,"Popgun":1591718400000,"洗剪吹":1685635200000,"劲歌热舞":1543507200000,"那栋楼":1422288000007,"敏感 (LH x Z.TAO)":1593705600000,"想自由":1748707200000,"几分之几":1766505600000,"你不知道的事":1700236800000,"八方来财":1723737600000,"Million Chapter":1703779200000,"下雨天的每一晚":1548874085616,"依赖":1748275200000,"坏杀手":1719072000000,"猜":1750953600000,"输情歌":1573142400000,"外南街1982":1673366400000,"NUNA":1660492800000,"半情歌":1752508800000,"赶路的蝴蝶":1734364800000,"故事商铺·下":1721404800000,"有，没有":1742486400000,"回到未来 国语老歌 (Remastered)":659980800000,"为爱做的一切":1316707200000,"R.":1537184302717,"爱丫爱丫":1647532800000,"Baller Mixtape":1768492800000,"H.":1577839215699,"恋爱笔记":1470326400000,"Sing 十年纪念新歌精选辑":1137081600000,"思念病":1709136000000,"从今以后":1538064000007,"怪天气":1600012800000,"异乡人":1661961600000,"温热蝙蝠日记":1588003200000,"他一定比我好":1646064000000,"抢先":1620489600000,"太久？":1538323200000,"八都坊":1667232000000,"Chill Beat·丘比特":1670947200000,"在你身边就失去超能力":1590163200000,"我知道（IKNOW）":1678118400000,"挚友":1684857600000,"爱，教会我们的事":1470326400000,"终于了解自由":1547049600000,"飞船失事":1644508800000,"Tizzy T":1620662400000,"做旧":1700150400000,"99":1756483200000,"D.emo":1646668800000,"夜行动物园":1534867200000,"输入法打可爱按第五":1633622400000,"爱？":1685203200000,"RNSOUL":1667683910619,"我听见雨的呼吸":1657296000000,"Julie":1585670400000,"CASANOVA":1673452800000,"If Only...":1562860800000,"直到我":1641830400000,"trust me":1619625600000,"抬头":1671465600000,"真爱失踪庆典":1687968000000,"和你的对话我不想排练":1633257453960,"小城":1633843922754,"雨 (中国传统色·音乐专辑)":1655740800000,"Fresh Soul":1630425600000,"飞":1625760000000,"梨涡":1634659200000,"没理由怪你":1623859200000,"圈养玫瑰":1682611200000,"Hey Baby Abr":1629648000000,"DIRTY SNOW":1638201600000,"飞飞":1700582400000,"LuvisDrug":1659110400000,"摘月亮":1617189326979,"Toryondacloud Vol.2:Top Asian":1661616000000,"想转阴":1672156800000,"不亏不欠":1622563200000,"粉红男孩拯救世界":1613145600000,"格桑花":1594742400000,"for ya（男声版）":1615392000000,"加了你的微信你不理我":1618502400000,"给时间一点时间":1613923200000,"珍宝":1666972800000,"无人提起":1606492800000,"雨靴":1560355200000,"我宝贝":1603886794055,"炊烟":1721923200000,"桃花劫":1651248000000,"Truthfully":1649347200000,"算主角":1682611200000,"今晚的星星也很亮":1607394673037,"那一种":1661235819817,"说好的爱呢":1688486400000,"SevenEmotionOnline":1677513600000,"藏式情歌":1689523200000,"侠盗猎爱手":1650902400000,"小韫":1688659200000,"王子":1696003200000,"十七八九":1612713600000,"中间人":1530720000000,"楼顶":1683648000000,"漂流":1692633600000,"IDOL":1682006400000,"夏日桑格利亚":1691078400000,"不在乎":1680364800000,"你不应该离开我":1581877482201,"怎么会":1686758400000,"我们来自不同地方：巴蜀之地":1725206400000,"抑郁":1631635200000,"万古药":1693324800000,"喜头悲尾":1692028800000,"王国之泪":1702051200000,"泪桥":1699545600000,"Post Child":1686585600000,"我的阁楼":1673971200000,"美好的世界":1701273600000,"3000":1703433600000,"Modern luv":1704556800000,"SAMURDER":1570959687555,"纳萨力克":1682611200000,"成嶋亮":1643818804747,"偷心":1524153600000,"答应我会幸福":1658937600000,"真心话就是大冒险":1641484800000,"我像一个傻瓜（Frowned blueface）":1570167330994,"大牌走在东里路":1692979200000,"计划里":1703260800000,"神经志":1514131200000,"月食(The Weeping Woman)":1545667200007,"瘦子":1709740800000,"天台爱":1663657781946,"仲夏之夜":1591109260817,"忧乐美":1640364565881,"Hola señorita":1654747729335,"养猪の王":1608132347855,"雪梨花开":1708617600000,"新说唱2024 第五期 (上)":1717171200000,"白石桥南":1698681600000,"奇幻漂流":1716998400000,"晚自修后":1694275200000,"别再找我的麻烦":1647360000000,"Be alone":1664467200000,"How I Shine":1719417600000,"0223":1652096224213,"爱你但说不出口":1721664000000,"玫瑰的花季":1724774400000,"面具ARIA":1731168000000,"处处遗憾":1616947200000,"有可能的夜晚":1549595243000,"很需要":1570723200000,"孤单心事":1556553600000,"月光、背影与海":1666195200000,"某年某月某天":1591891200000,"感情事故":1608912000000,"祝你爱我到天荒地老":1559664000000,"你想要的":1585324800000,"夏夜最后的烟火":1601308800000,"失眠症候群":1576252800000,"初恋那件小事 电视剧原声带":1571760000000,"晚安":1555603200000,"嗜好":1568995200000,"刻在心底的你":1713542400000,"'18'The album":1691769600000,"PUA":1673020800000,"轻描淡写":1668873600000,"细嚼慢咽":1677859200000,"三生有幸":1727193600000,"沦陷":1716912000000,"树洞音乐会":1661013263133,"不断Part2（h3R3 Remix）":1582473600000,"余佳运 SINCE 1994":1567353600000,"圣尼古拉斯的雪天":1608739200000,"Feel My Soul":1614302410781,"草履虫":1715616000000,"三心二意":1740672000000,"我的爱没前奏":1734624000000,"值得":1690646400000,"曈":1745596800000,"振作！！！！！":1737129600000,"死疙瘩Pt.2":1740153600000,"你幸福了那我呢":1727971200000,"小小宇":1676736000000,"雨季秘密":1716480000000,"无一幸免":1719244800000,"灵魂破碎综合征":1724860800000,"普鲁斯特效应":1671465600000,"不做你的朋友":1605003942529,"清醒梦":1693843200000,"慢冷":1703260800000,"你抱着我掉眼泪":1721404800000,"迷失的黑夜":1629388800000,"失约海2.0":1724083200000,"独行侠+爱如潮水（Remix）":1628784000000,"心动":1663948800000,"夜色滚烫":1635264000000,"雨下一整夜":1719590400000,"都市霓虹":1697126400000,"蒙特卡洛在哪":1729180800000,"牛窝坑秋冬随笔2024":1734710400000,"暴雨":1666800000000,"Born 2 Be":1587139200000,"丘比特":1645521663683,"My Back":1576927946604,"MOSLOS":1695916800000,"华语流行金曲2024":1732809600000,"讴歌":1702656000000,"我最喜欢冷天气":1706803200000,"牛窝坑之子":1717948800000,"寂寞寂寞不好":1553788800000,"Songs 4 Ladies":1753372800000,"nightfall EP":1709395200000,"昨夜风今宵月":1751385600000,"杨过":1751126400000,"Know My Name":1752595200000,"即将上映":1577116800000,"Yu":1714060800000,"不对等天体（洛希极限）":1671206400000,"45m²":1751558400000,"YUN":1592755200000,"最好的都给你":1621440000000,"幸福三部曲":1470672000000,"九月底":1542643200000,"云海在唱歌":1758384000000,"解药":1676390400000,"裂缝":1673020800000,"错觉":1695830400000,"洛希极限·下":1671984000000,"透明轨迹":1636473600000,"我转身时最爱你":1663776000000,"关机又关机":1610467200000,"哎呦喂":1602604800000,"粉桃A (下)":1689350400000,"Darling":1732550400000,"祝她越来越好":1688659200000,"10.21":1603209600000,"渐渐忘记":1692633600000,"害怕失去你":1663948800000,"怎么交代":1682438400000,"双鱼座&":1671465600000,"脏鸽子":1740153600000,"杰尼龟":1656604800000,"粉桃A":1653926400000,"是想你的声音啊（说唱版）":1604246400000,"22秒":1700236800000,"COCO":1585670400000,"痛快":1582646400000,"算了吧":1640966400000,"Aioz≠林昭良":1755014400000,"skeletons":1563206400000,"2 soon":1534780800000,"WANTCHU":1754582400000,"Jasmine":1754582400000,"爱上你算我贱":1647792000000,"旷野":1766764800000,"城外":1684684800000,"梦游":1677254400000,"平行线":1664121600000,"你":1574760147721,"小胡同":1646841600000,"瞬":1689523200000,"雨天（你能体谅我有雨天）":1671033600000,"夕阳落":1755964800000,"蓝月亮":1716134400000,"我的雷雨季电台":1715961600000,"Hello（爱是怪兽）":1671897600000,"EXIT":1757606400000,"小白":1734969600000,"泪海":1657296000000,"When the world is came，take it！":1644336000000,"魔咒":1753372800000,"GUOXIA":1723737600000,"极乐鸟":1740412800000,"世界末日":1589904000000,"空白":1755187200000,"别说":1675958400000,"亚热带季风气候":1749225600000,"圣诞雪":1671724800000,"心结":1753372800000,"低维度躯体改造":1690992000000,"左转灯 (1000 Times +1)":1760630400000,"凭什么爱我":1760371200000,"pain is good":1703952000000,"到时说爱我":1759161600000,"别对我说爱（pt.2）":1618156800000,"beginAgain":1737734400000,"BLACKBIRRRD":1762099200000,"KNIFE LUV":1714665600000,"冬":1699372800000,"底牌":1708704000000,"关于思念":1729353600000,"失温":1768147200000,"落花流水":1709049600000,"熊熊烈火":1699632000000,"巨像":1582819200000,"TOTEM（图腾）":1667318400000,"星河水手":1661875200000,"爱也不爱":1703347200000,"说":1748534400000,"奇迹发生前的准备工作":1697212800000,"茶花开了":1757606400000,"Crush on":1581609600000,"定格":1760025600000,"跟悲伤结了帐":1761753600000,"THE PROTÉGÉ":1774454400000,"遇上你之前的我":1712851200000,"去北极忘记你":1719417600000,"颜色":1746460800000,"Swag&Dollar":1776528000000,"其实我会痛":1777046400000,"favorite":1776528000000,"单程票":1770739200000,"玻璃 demo":1782144000000,"二驴子传奇！ 2 DONKEY LEGEND！":1748361600000,"乡下的老鼠":1780675200000,"致弥赛亚 ToMessiah":1704556800000,"车窗爱（Wind Luv）":1777392000000,"客客气气 COURTESY":1783008000000,"Wanderer":1784476800000,"Yellow ELong":1616161096827,"发生在闷热夏天":1786636800000,"ANGELIC":1788624000000,"重复的日常":1773936000000,"回到你身边 (不插电)":1794844800000,"重返地球":1572537600000,"ON调":1795795200000,"雪化作泪滴 (Old Tape)":1793376000000,"很怪很怪":1791820800000,"双手紧握麦克风":1764259200000,"116":1636366857967,"Baller":1771689600000,"莲華":1786723200000,"星星":1792857600000,"跪下":1748102400000,"瘾":1737648000000,"相机":1756483200000,"成全":1795190400000,"示弱":1773158400000,"软肋":1795190400000,"心跳":1796918400000,"情歌":1723737600000,"巷子内":1573142400000,"X":1470326400000,"绝对收藏":1137081600000,"橙月":1385395200000,"你（正式版）":1574760147721,"玻璃":1782144000000};
const ARTIST_PY = {"陶喆": "T|tao zhe", "沙一汀EL": "S|sha yi ting el", "金海心": "J|jin hai xin", "Gibb-Z黄泽/ICE杨长青": "G|gibb-z huang ze /ice yang chang qing", "沈以诚": "S|shen yi cheng", "KnowKnow": "K|knowknow", "莫文蔚": "M|mo wen wei", "杜宣达": "D|du xuan da", "Alec Benjamin": "A|alec benjamin", "是的麦克雷": "S|shi de mai ke lei", "王澳楠EVE": "W|wang ao nan eve", "UDG Records/Yoyi": "U|udg records/yoyi", "花儿乐队": "H|hua er yue dui", "王力宏": "W|wang li hong", "en（王翊恩）": "E|en（ wang yi en ）", "张震岳": "Z|zhang zhen yue", "张震岳/蔡健雅": "Z|zhang zhen yue / cai jian ya", "方大同": "F|fang da tong", "梁淞Tsong/鬼鬼_非凡Gus": "L|liang song tsong/ gui gui _ fei fan gus", "马思唯/KnowKnow/Higher Brothers": "M|ma si wei /knowknow/higher brothers", "马思唯/JZlee": "M|ma si wei /jzlee", "火鸡": "H|huo ji", "菲菲公主（陆绮菲）": "F|fei fei gong zhu （ lu qi fei ）", "逃跑计划": "T|tao pao ji hua", "呆呆破": "D|dai dai po", "杨丞琳": "Y|yang cheng lin", "NIAN424/Ty.": "N|nian424/ty.", "虎皮蛋": "H|hu pi dan", "TC": "T|tc", "菲道尔": "F|fei dao er", "黄安": "H|huang an", "郭顶": "G|guo ding", "颜人中": "Y|yan ren zhong", "金润吉": "J|jin run ji", "侃迪kandi": "K|kan di kandi", "许嵩": "X|xu song", "KUAN": "K|kuan", "kkluv": "K|kkluv", "CashTrippy": "C|cashtrippy", "沧桑Cang333/Vital马睿骋": "C|cang sang cang333/vital ma rui cheng", "余佳运": "Y|yu jia yun", "侯东Holdon": "H|hou dong holdon", "野生三十": "Y|ye sheng san shi", "bi8bo": "B|bi8bo", "满舒克/Jony J": "M|man shu ke /jony j", "Y.Z.H于哲浩/李晨曦Chrisulous": "Y|y.z.h yu zhe hao / li chen xi chrisulous", "李大奔BENZO": "L|li da ben benzo", "Kc": "K|kc", "张方钊/罗福兴/水皮波/河北吴孟达": "Z|zhang fang zhao / luo fu xing / shui pi bo / he bei wu meng da", "马赛克": "M|ma sai ke", "齐晨": "Q|qi chen", "鹿晗/黄子韬": "L|lu han / huang zi tao", "王安宇": "W|wang an yu", "Lil Asian": "L|lil asian", "江源东": "J|jiang yuan dong", "安洛贤/MIKO": "A|an luo xian /miko", "探长": "T|tan zhang", "二硕": "E|er shuo", "J. Sheon": "J|j. sheon", "张杰": "Z|zhang jie", "队长": "D|dui zhang", "step.jad依加": "S|step.jad yi jia", "step.jad依加/李佳隆": "S|step.jad yi jia / li jia long", "h3R3": "H|h3r3", "h3R3/丁肆Dicey": "H|h3r3/ ding si dicey", "蔡琴": "C|cai qin", "王若琳": "W|wang ruo lin", "李子豪(HtFR)/大喜": "L|li zi hao (htfr)/ da xi", "张国政": "Z|zhang guo zheng", "User116/scarletchoir": "U|user116/scarletchoir", "李子豪(HtFR)": "L|li zi hao (htfr)", "hush！": "H|hush！", "陈小春": "C|chen xiao chun", "Gen Neo": "G|gen neo", "YELLOW黄宣/9m88": "Y|yellow huang xuan /9m88", "谟西Mercy": "M|mo xi mercy", "谟西Mercy/P-Kid/邓典果DDG": "M|mo xi mercy/p-kid/ deng dian guo ddg", "柳戈": "L|liu ge", "Gordon Flanders": "G|gordon flanders", "桃德李Todd Li": "T|tao de li todd li", "刘思鉴/桃德李Todd Li": "L|liu si jian / tao de li todd li", "Cheeze/REDBOI": "C|cheeze/redboi", "张洢豪": "Z|zhang yi hao", "刘思鉴": "L|liu si jian", "李学仕/Alvin艾尔文/Sapling/CashMoon/聚星未来": "L|li xue shi /alvin ai er wen /sapling/cashmoon/ ju xing wei lai", "周兴哲": "Z|zhou xing zhe", "TizzyT": "T|tizzyt", "TizzyT/万妮达Vinida Weng": "T|tizzyt/ wan ni da vinida weng", "江辰": "J|jiang chen", "陈令韬": "C|chen ling tao", "Nxmad诺曼德": "N|nxmad nuo man de", "VEEZiE李魏西": "V|veezie li wei xi", "YKEY": "Y|ykey", "THOME": "T|thome", "ØZI": "Ø|øzi", "青井": "Q|qing jing", "sunkis 宋秉勤": "S|sunkis  song bing qin", "ZERONE/焦阿琳/康熙": "Z|zerone/ jiao a lin / kang xi", "buckit 陈楒潼": "B|buckit  chen si tong", "Matt吕彦良": "M|matt lv yan liang", "Milie": "M|milie", "赵珂": "Z|zhao ke", "暴躁的兔子": "B|bao zao de tu zi", "那奇沃夫": "N|na qi wo fu", "RICHNOMADIC": "R|richnomadic", "功夫胖KUNGFU-PEN/KEY.L刘聪/THE-BETA": "G|gong fu pang kungfu-pen/key.l liu cong /the-beta", "CashTrippy/KKECHO": "C|cashtrippy/kkecho", "太帅了花/Copy/徐浩城": "T|tai shuai le hua /copy/ xu hao cheng", "Toryondacloud": "T|toryondacloud", "江皓南": "J|jiang hao nan", "Aaron Young": "A|aaron young", "曲甲/YOUNG13DBABY": "Q|qu jia /young13dbaby", "曲甲/wweimm微米": "Q|qu jia /wweimm wei mi", "曲甲": "Q|qu jia", "Dobi": "D|dobi", "制造热搜/果妹/Dobi": "Z|zhi zao re sou / guo mei /dobi", "队长/Dobi": "D|dui zhang /dobi", "SSr/Dobi/饺子/ljz329": "S|ssr/dobi/ jiao zi /ljz329", "A1 TRIP/Dobi": "A|a1 trip/dobi", "陈柯霓（CHENge）/Dobi": "C|chen ke ni （chenge）/dobi", "Lucdm/Ulena": "L|lucdm/ulena", "Lukie.Y": "L|lukie.y", "杨继森7up": "Y|yang ji sen 7up", "才昂仁增": "C|cai ang ren zeng", "Oliver Jiang/NoLabelCrew": "O|oliver jiang/nolabelcrew", "Steven": "S|steven", "王子明": "W|wang zi ming", "黄恺": "H|huang kai", "Ice Paper": "I|ice paper", "Ice Paper/Lil Howcy": "I|ice paper/lil howcy", "NaCho": "N|nacho", "Yaoanzhu/Taisheng Music": "Y|yaoanzhu/taisheng music", "niney/恒星": "N|niney/ heng xing", "BOBBYNOPEACE": "B|bobbynopeace", "yilun!": "Y|yilun!", "Brian Cheng": "B|brian cheng", "BOBBYNOPEACE/JinJiBeWater_隼": "B|bobbynopeace/jinjibewater_ sun", "荨麻疹": "X|xun ma zhen", "Mosedontbesilly/Top Barry/INDEcompany": "M|mosedontbesilly/top barry/indecompany", "ZERONE/Top Barry": "Z|zerone/top barry", "SASIOVERLXRD": "S|sasioverlxrd", "SASIOVERLXRD/连麻Swimming": "S|sasioverlxrd/ lian ma swimming", "张方钊/河北吴孟达": "Z|zhang fang zhao / he bei wu meng da", "张方钊": "Z|zhang fang zhao", "河北吴孟达/张方钊": "H|he bei wu meng da / zhang fang zhao", "张方钊/河北吴孟达/WASTED CLUB": "Z|zhang fang zhao / he bei wu meng da /wasted club", "王子明/WYAN王毓千": "W|wang zi ming /wyan wang yu qian", "丁世光": "D|ding shi guang", "Yaoanzhu/GNO": "Y|yaoanzhu/gno", "Yaoanzhu/Ranhot": "Y|yaoanzhu/ranhot", "Yaoanzhu/JinJiBeWater_隼": "Y|yaoanzhu/jinjibewater_ sun", "Yaoanzhu/xxxmiracle": "Y|yaoanzhu/xxxmiracle", "Yaoanzhu": "Y|yaoanzhu", "A1 TRIP/Kevin罗凯文/Yaoanzhu": "A|a1 trip/kevin luo kai wen /yaoanzhu", "罗言/JinJiBeWater_隼": "L|luo yan /jinjibewater_ sun", "三火flame": "S|san huo flame", "沧桑Cang333": "C|cang sang cang333", "沧桑Cang333/Kevin罗凯文": "C|cang sang cang333/kevin luo kai wen", "三火flame/沧桑Cang333": "S|san huo flame/ cang sang cang333", "YKEY/梁硕 SHEK": "Y|ykey/ liang shuo  shek", "姚御正Zed": "Y|yao yu zheng zed", "沧桑Cang333/三火flame": "C|cang sang cang333/ san huo flame", "Top Barry/INDEcompany": "T|top barry/indecompany", "BlackC": "B|blackc", "Karencici": "K|karencici", "胥睿": "X|xu rui", "1CEKary艾斯凯瑞/Tlatre特雷西": "#|1cekary ai si kai rui /tlatre te lei xi", "颜人中/VaVa毛衍七": "Y|yan ren zhong /vava mao yan qi", "虎皮蛋/沧桑Cang333/Starling8": "H|hu pi dan / cang sang cang333/starling8", "虎皮蛋/Choco/DRODUMANA": "H|hu pi dan /choco/drodumana", "虎皮蛋/曲甲/沧桑Cang333": "H|hu pi dan / qu jia / cang sang cang333", "有三/TizzyT": "Y|you san /tizzyt", "贾格JuggShots": "J|jia ge juggshots", "KEST": "K|kest", "王子为": "W|wang zi wei", "大D(DLyn)": "D|da d(dlyn)", "罗森涛": "L|luo sen tao", "温政贤": "W|wen zheng xian", "绵阳STAR/康熙": "M|mian yang star/ kang xi", "绵阳STAR/柴行敏": "M|mian yang star/ chai xing min", "那奇沃夫/yihuik苡慧": "N|na qi wo fu /yihuik yi hui", "Show K": "S|show k", "高旭": "G|gao xu", "高旭/AnsrJ": "G|gao xu /ansrj", "WiFi歪歪/Mikey-18": "W|wifi wai wai /mikey-18", "极品贵公子/1CEKary艾斯凯瑞": "J|ji pin gui gong zi /1cekary ai si kai rui", "吴炳文/sea蕊": "W|wu bing wen /sea rui", "h3R3/吴炳文": "H|h3r3/ wu bing wen", "sea蕊/吴炳文": "S|sea rui / wu bing wen", "吴炳文": "W|wu bing wen", "叶明净": "Y|ye ming jing", "ICE杨长青": "I|ice yang chang qing", "SFNT/TizzyT/有三/HEAT J/Crazy C": "S|sfnt/tizzyt/ you san /heat j/crazy c", "THE-BETA/功夫胖KUNGFU-PEN/陈一豪Clear/Kimmick/INDEcompany": "T|the-beta/ gong fu pang kungfu-pen/ chen yi hao clear/kimmick/indecompany", "Vansdaddy": "V|vansdaddy", "董唧唧": "D|dong ji ji", "mac ova seas": "M|mac ova seas", "mac ova seas/付思遥": "M|mac ova seas/ fu si yao", "Vansdaddy/黄格雷": "V|vansdaddy/ huang ge lei", "DeeZoo": "D|deezoo", "Vansdaddy/mac ova seas": "V|vansdaddy/mac ova seas", "曹格": "C|cao ge", "ZAVIS": "Z|zavis", "SETI/mac ova seas": "S|seti/mac ova seas", "庄淇玟(29#)": "Z|zhuang qi wen (29#)", "Vinz-T": "V|vinz-t", "Vinz-T/MacDiego迪椰果": "V|vinz-t/macdiego di ye guo", "宫阁": "G|gong ge", "石凯/万妮达Vinida Weng": "S|shi kai / wan ni da vinida weng", "YangYang": "Y|yangyang", "刘兆宇/YangYang": "L|liu zhao yu /yangyang", "Aioz": "A|aioz", "Aioz/江楠": "A|aioz/ jiang nan", "Aioz/YangYang": "A|aioz/yangyang", "Aioz/Kevin罗凯文": "A|aioz/kevin luo kai wen", "YangYang/Aioz": "Y|yangyang/aioz", "制造热搜/果妹/江偌绮（傲七爷）/Aioz": "Z|zhi zao re sou / guo mei / jiang ruo qi （ ao qi ye ）/aioz", "Aioz/Young 7": "A|aioz/young 7", "Aioz/董唧唧": "A|aioz/ dong ji ji", "Aioz/张天枢/刘思达": "A|aioz/ zhang tian shu / liu si da", "Aioz/Dobi": "A|aioz/dobi", "keshi": "K|keshi", "蔡徐坤": "C|cai xu kun", "周汤豪": "Z|zhou tang hao", "郑润泽": "Z|zheng run ze", "郑润泽/队长": "Z|zheng run ze / dui zhang", "BlackTheDevil": "B|blackthedevil", "BlackTheDevil/K.Zoom钟麒": "B|blackthedevil/k.zoom zhong qi", "罗言": "L|luo yan", "郑润泽/罗言": "Z|zheng run ze / luo yan", "TINY7": "T|tiny7", "李佳隆/等一下就回家": "L|li jia long / deng yi xia jiu hui jia", "8bite": "#|8bite", "KANNA BUSH/李佳隆": "K|kanna bush/ li jia long", "Pank/罗凯元": "P|pank/ luo kai yuan", "KIV": "K|kiv", "罗湘骏eiteen": "L|luo xiang jun eiteen", "白静晨": "B|bai jing chen", "派伟俊/mac ova seas": "P|pai wei jun /mac ova seas", "ksovii": "K|ksovii", "Lucdm/Louis 1520": "L|lucdm/louis 1520", "Louis 1520": "L|louis 1520", "GALI": "G|gali", "CranetheBlue/林姿辰": "C|cranetheblue/ lin zi chen", "DRODUMANA/Tayii": "D|drodumana/tayii", "Max李玄/邹沛沛": "M|max li xuan / zou pei pei", "Max李玄": "M|max li xuan", "张方钊/刘思鉴": "Z|zhang fang zhao / liu si jian", "刘思鉴/孙盛希": "L|liu si jian / sun sheng xi", "加木": "J|jia mu", "李浩玮": "L|li hao wei", "邓裕兴XDar": "D|deng yu xing xdar", "Gareth.T/揽佬SKAI ISYOURGOD": "G|gareth.t/ lan lao skai isyourgod", "Gareth.T": "G|gareth.t", "ayin印/SASIOVERLXRD": "A|ayin yin /sasioverlxrd", "派伟俊": "P|pai wei jun", "ayin印": "A|ayin yin", "Nxmad诺曼德/RICOTSOHOT": "N|nxmad nuo man de /ricotsohot", "Oce For张曦": "O|oce for zhang xi", "鹤 The Crane": "H|he  the crane", "elong/Lil Morty": "E|elong/lil morty", "刘思鉴/沙一汀EL": "L|liu si jian / sha yi ting el", "ZEBIII/口": "Z|zebiii/ kou", "方适": "F|fang shi", "郭一凡": "G|guo yi fan", "吉他张/TOYOKI": "J|ji ta zhang /toyoki", "刘思鉴/后弦": "L|liu si jian / hou xian", "Cheeze/Trazzy/雾明": "C|cheeze/trazzy/ wu ming", "周言赫": "Z|zhou yan he", "FAMAS/泰格西": "F|famas/ tai ge xi", "袁一琦": "Y|yuan yi qi", "Hidoyard": "H|hidoyard", "UDG Records/Hidoyard": "U|udg records/hidoyard", "Viima/redwhite": "V|viima/redwhite", "Viima": "V|viima"};
const TRACKS = SONG_SRC
.filter(r => ADMIN_HIDDEN.indexOf(r[0] + '\u0001' + r[1]) < 0)
.map(r => ({t:r[0], a:r[1], al:r[2], pic:r[3], g:r[4], m:r[5]}));
const $ = s => document.querySelector(s);
/* 每首歌派生的配色与封面字（色相按歌手名散列，同一位歌手颜色一致） */
function hueOf(str){
let h = 0;
for(let i = 0; i < str.length; i++){
h = (h * 31 + str.charCodeAt(i)) % 360;
}
return h;
}
TRACKS.forEach(r => {
const h = hueOf(r.a);
r.c1 = 'hsl(' + h + ' 60% 70%)';
r.c2 = 'hsl(' + ((h + 32) % 360) + ' 50% 38%)';
r.ch = r.t.trim().charAt(0).toUpperCase();
});
const ARTIST_TOTAL = new Set(TRACKS.map(r => r.a)).size;
const state = {
tag:'全部', mood:'全部', artist:'全部',
query:'', sortMode:'default', showAll:false, hotSort:false,
/* 抽签的名字：进页面时定一次。同一分类下无论点多少次随机、切走再切回来，
都按这个名字洗出同一批；只有「换一批」会换个名字重洗 */
seed:(Math.random() * 2147483647) | 0,
batch:[], idx:-1,
/* 心动 / 情绪两种模式：heart 是原来的心动卡，mood 让卡片右侧按钮变成「情绪」入口，
筛选栏换成情绪分类。切换模式会清空卡片 */
mode:'heart'
};
/* 情绪分类：七类——由暖到冷再到燃：
甜蜜/浪漫/怀旧/深夜/悲伤/苦情/律动。数量从阵列里现算，不写死；某类 0 首就不出现 */
const MOOD_ORDER = ['甜蜜','浪漫','怀旧','深夜','悲伤','苦情','律动'];
/* 试听用：每首歌的网易云 id，键是「歌名\u0001歌手」，外链 outer/url 靠它拼 */
const NID = {"Susan 说\u0001陶喆":150433,"普通女孩\u0001沙一汀EL":2617646167,"所以你睡了没\u0001沙一汀EL":1449416890,"阳光下的星星\u0001金海心":247821,"陪着你走\u0001Gibb-Z黄泽/ICE杨长青":497034035,"形容\u0001沈以诚":1336856864,"坦白\u0001KnowKnow":1903349476,"慢慢喜欢你\u0001莫文蔚":541687281,"想你就写信\u0001杜宣达":2147121102,"你的目光 (The Way You Felt)\u0001Alec Benjamin":1851330148,"情感问题\u0001是的麦克雷":2132855051,"请和这样的我恋爱吧\u0001王澳楠EVE":2706347956,"医生\u0001UDG Records/Yoyi":3445099131,"我们能不能不分手\u0001花儿乐队":357324,"大城小爱(Live)\u0001王力宏":25643093,"心跳\u0001en（王翊恩）":2690170798,"再见\u0001张震岳":185726,"爱我别走\u0001张震岳":185919,"路口\u0001张震岳":185704,"小宇\u0001张震岳":185712,"思念是一种病\u0001张震岳/蔡健雅":185700,"才二十三\u0001方大同":2619125556,"月亮代表谁的心\u0001陶喆":150564,"Angel\u0001陶喆":150558,"寂寞的季节\u0001陶喆":150524,"不如不见面\u0001梁淞Tsong/鬼鬼_非凡Gus":571472967,"迷途羔羊\u0001张震岳":454698657,"阿姆斯特丹\u0001马思唯/KnowKnow/Higher Brothers":1426022019,"Coco Elva Tia\u0001马思唯/JZlee":1960619633,"爱不单行\u0001火鸡":1919322135,"第57次取消发送\u0001菲菲公主（陆绮菲）":2692390754,"一万次悲伤\u0001逃跑计划":25706279,"一直很安静\u0001呆呆破":2039992778,"雨爱\u0001杨丞琳":316100,"珍珠\u0001NIAN424/Ty.":2119753003,"从此以后\u0001虎皮蛋":2096450067,"Leave Me Alone（寂寞作伴）\u0001TC":1806634682,"WMXGHZYSQN\u0001菲道尔":2048833297,"新鸳鸯蝴蝶梦\u0001黄安":95410,"我们俩\u0001郭顶":85571,"只你\u0001颜人中":2660015954,"再次爱上你\u0001金润吉":1936095074,"COCO\u0001侃迪kandi":1942642603,"幻听\u0001许嵩":167655,"红豆\u0001方大同":28029104,"拜托拜托\u0001王澳楠EVE":2674100174,"Jessiya\u0001KUAN":1825882196,"甜甜圈\u0001kkluv":1846273697,"南风\u0001CashTrippy":2099605759,"公路商店（issue）\u0001沧桑Cang333/Vital马睿骋":2085709355,"情话\u0001余佳运":491787693,"99%\u0001侯东Holdon":2102067411,"漩涡\u0001野生三十":2002675794,"收藏\u0001呆呆破":1496828617,"shut up\u0001bi8bo":1893932769,"Lost \u0001满舒克/Jony J":479979029,"巴陵戏\u0001Y.Z.H于哲浩/李晨曦Chrisulous":2615442932,"告白\u0001李大奔BENZO":2010567820,"戒断反应\u0001Kc":2063648124,"霓虹旅店\u0001Kc":1454142620,"洗剪吹\u0001张方钊/罗福兴/水皮波/河北吴孟达":2052047239,"霓虹甜心\u0001马赛克":1329719698,"那栋楼\u0001齐晨":30373633,"敏感 (LH x Z.TAO)\u0001鹿晗/黄子韬":1460568564,"想自由\u0001王安宇":2709792992,"几分之几\u0001en（王翊恩）":3331727541,"你不知道的事\u0001en（王翊恩）":2100690771,"情歌\u0001en（王翊恩）":2613025821,"同花顺\u0001en（王翊恩）":2709706245,"HK NIGHT\u0001Lil Asian":2112299261,"下雨天的每一晚\u0001江源东":1343152270,"依赖\u0001安洛贤/MIKO":2708875000,"坏杀手\u0001探长":2601212283,"猜\u0001二硕":2719013830,"输情歌\u0001J. Sheon":1940638362,"Layla蕾拉\u0001张杰":2008003739,"NUNA\u0001队长":1971912772,"半情歌\u0001step.jad依加":2717035826,"赶路的蝴蝶\u0001step.jad依加/李佳隆":2656534424,"我要你别离开\u0001h3R3":2092227301,"有，没有\u0001h3R3/丁肆Dicey":2685578497,"南屏晚钟 (Remastered)\u0001蔡琴":211637,"亲密爱人\u0001王若琳":25698047,"R.\u0001李子豪(HtFR)/大喜":1310728498,"爱丫爱丫\u0001张国政":1929356672,"背对背 (feat. scarletchoir)\u0001User116/scarletchoir":3339257959,"H.\u0001李子豪(HtFR)":1413522653,"第三人称\u0001hush！":1303219343,"0932\u0001陈小春":63781,"思念病\u0001step.jad依加":2129927846,"从今以后\u0001Gen Neo":1311347178,"怪天气\u0001YELLOW黄宣/9m88":1478130362,"小小虫\u0001方大同":28029120,"年轮\u0001谟西Mercy":1976846940,"夜访吸血鬼\u0001谟西Mercy/P-Kid/邓典果DDG":1976840919,"温热蝙蝠日记Acoustic\u0001柳戈":1444242241,"他一定比我好\u0001Gordon Flanders":1923502663,"抢先\u0001桃德李Todd Li":1843257545,"太久\u0001刘思鉴/桃德李Todd Li":1314154490,"八都坊\u0001Cheeze/REDBOI":1994366661,"小雨预告\u0001张洢豪":2006237911,"在你身边就失去超能力\u0001刘思鉴":1450083773,"我知道（IKNOW）\u0001李学仕/Alvin艾尔文/Sapling/CashMoon/聚星未来":2027982543,"挚友\u0001周兴哲":2049541052,"你，好不好？\u0001周兴哲":424264505,"怎么了\u0001周兴哲":1336990251,"飞船失事\u0001TizzyT":1919218299,"噩梦\u0001TizzyT":1844149003,"冷战\u0001TizzyT/万妮达Vinida Weng":2100329027,"99\u0001TizzyT":2741144144,"有种EMO版\u0001江辰":1926226994,"Wanna be with you\u0001TizzyT/万妮达Vinida Weng":1303273421,"输入法打可爱按第五\u0001陈令韬":1885100923,"Say goodbye\u0001Nxmad诺曼德":2050684657,"Tell Me You Love Me\u0001VEEZiE李魏西":1995939043,"我听见雨的呼吸\u0001YKEY":1962019148,"Julie\u0001THOME":1436511992,"1 AM\u0001THOME":2013290415,"If Only...\u0001ØZI":1376705584,"直到我\u0001青井":1909949451,"trust me\u0001sunkis 宋秉勤":1838763739,"抬头\u0001ZERONE/焦阿琳/康熙":2006776859,"真爱失踪庆典\u0001火鸡":2059845226,"和你的对话我不想排练\u0001buckit 陈楒潼":1883144095,"小城\u0001火鸡":1885843845,"雨\u0001Matt吕彦良":1961282159,"夏夜晴朗的晚上\u0001Matt吕彦良":1871871951,"飞\u0001Matt吕彦良":1857026754,"小心温差\u0001Matt吕彦良":1871868391,"梨涡\u0001Milie":1888390861,"没理由怪你\u0001赵珂":1850235304,"圈养玫瑰\u0001暴躁的兔子":2042901789,"Hey Baby Abr\u0001那奇沃夫":1872177206,"结疤（Prod. JpBeatz)\u0001RICHNOMADIC":1899129641,"飞飞\u0001功夫胖KUNGFU-PEN/KEY.L刘聪/THE-BETA":2100624065,"LuvisDrug\u0001CashTrippy/KKECHO":1967273681,"遇见我算是你背时\u0001太帅了花/Copy/徐浩城":1833894313,"绫波丽\u0001Toryondacloud":1974976095,"想转阴\u0001江皓南":2009804890,"不亏不欠\u0001Aaron Young":1842966062,"草原上的姑娘\u0001曲甲/YOUNG13DBABY":1815387596,"格桑花\u0001曲甲/wweimm微米":1457071982,"Without U\u0001曲甲":1815389961,"for ya（男声版）\u0001曲甲":1826228778,"加了你的微信你不理我\u0001曲甲":1837268325,"给时间一点时间\u0001曲甲":1821804731,"珍宝\u0001Dobi":1993448823,"无人提起\u0001制造热搜/果妹/Dobi":1496579012,"雨靴\u0001Dobi":1371525490,"我宝贝\u0001Dobi":1490689567,"炊烟\u0001队长/Dobi":2608797166,"桃花劫\u0001SSr/Dobi/饺子/ljz329":1942756623,"Truthfully\u0001A1 TRIP/Dobi":1934233831,"算主角\u0001陈柯霓（CHENge）/Dobi":2042588395,"今晚的星星也很亮\u0001Lucdm/Ulena":1501414559,"那一种\u0001Lukie.Y":2022113344,"竹篮打水\u0001Lukie.Y":2000325260,"说好的爱呢\u0001杜宣达":2046186674,"受罪（So sick）\u0001杨继森7up":2025212040,"藏式情歌\u0001才昂仁增":2064407747,"侠盗猎爱手\u0001Oliver Jiang/NoLabelCrew":1941659161,"小韫\u0001Steven":2061662833,"末日\u0001王子明":2081609342,"Waiting for Love\u0001黄恺":1913064744,"中间人\u0001Ice Paper":864498975,"楼顶\u0001Ice Paper/Lil Howcy":2046182502,"漂流\u0001NaCho":2075835083,"颜如玉\u0001李大奔BENZO":2040912570,"夏日桑格利亚\u0001Yaoanzhu/Taisheng Music":2069281961,"不在乎\u0001YKEY":2034821593,"你不应该离开我（不插电版）\u0001YKEY":1423873079,"怎么会\u0001YKEY":2055215325,"00:01\u0001YKEY":2015332397,"抑郁\u0001YKEY":1878259006,"万古药\u0001CashTrippy":2077750463,"喜头悲尾\u0001niney/恒星":2073418957,"奢侈品\u0001BOBBYNOPEACE":2106090641,"泪桥\u0001火鸡":2098571152,"乐透 Lötto\u0001yilun!":2053842430,"我的阁楼\u0001Brian Cheng":2015623102,"無视 Ft.JinJiBeWater隼\u0001BOBBYNOPEACE/JinJiBeWater_隼":2106090657,"不想听你哭\u0001荨麻疹":2104091132,"3000\u0001Mosedontbesilly/Top Barry/INDEcompany":2111546504,"温热蝙蝠日记（钢琴版）\u0001柳戈":1444242240,"刀子嘴豆腐心\u0001ZERONE/Top Barry":2112788607,"___(Prod.AIRAVATA)\u0001SASIOVERLXRD":1397330334,"人马(Prod.TrezBOIGrout)\u0001SASIOVERLXRD":2042362102,"玛奇玛 (Prod.muto)\u0001SASIOVERLXRD":1917411376,"偷心\u0001SASIOVERLXRD/连麻Swimming":554322674,"真心话就是大冒险 (Ft.河北Ye)\u0001张方钊/河北吴孟达":1967704614,"真心话就是大冒险\u0001张方钊":1907797858,"我像一个傻瓜（Frowned blueface）\u0001河北吴孟达/张方钊":1394997085,"龙卷风\u0001张方钊/河北吴孟达/WASTED CLUB":2072590350,"计划里\u0001王子明/WYAN王毓千":2110938915,"如果我们当时一起会怎么样\u0001丁世光":525240762,"月食(The Weeping Woman)\u0001丁世光":1335387431,"瘦子\u0001丁世光":2132838764,"天台爱\u0001Yaoanzhu/GNO":1982945653,"仲夏之夜你从星空奔向我的眼睛（Prod.Pink)\u0001Yaoanzhu/Ranhot":1452762613,"忧乐美 (Feat.JinJiBeWater隼)\u0001Yaoanzhu/JinJiBeWater_隼":1906145486,"Hola señorita (Prod.by SH)\u0001Yaoanzhu/xxxmiracle":1954632414,"养猪\u0001Yaoanzhu":1804960163,"雪梨花开\u0001A1 TRIP/Kevin罗凯文/Yaoanzhu":2128131990,"小地方大梦想 (Live)\u0001罗言/JinJiBeWater_隼":2161988154,"如果我只是张焱 谁会爱我真切\u0001三火flame":2095000933,"白桃花\u0001三火flame":2069682162,"海蚀崖\u0001沧桑Cang333":2114797978,"晚自修后\u0001沧桑Cang333/Kevin罗凯文":2080510256,"被你骗 和你吻\u0001三火flame/沧桑Cang333":2094995270,"别再找我的麻烦\u0001YKEY/梁硕 SHEK":1928450366,"Be alone\u0001姚御正Zed":1985423465,"最近 也不是最近\u0001沧桑Cang333/三火flame":2161220020,"Marry\u0001Top Barry/INDEcompany":2154520553,"为什么还不来\u0001BlackC":1945988141,"爱你但说不出口\u0001Karencici":2609838360,"玫瑰的花季\u0001胥睿":2621668131,"面具ARIA\u00011CEKary艾斯凯瑞/Tlatre特雷西":2644605326,"处处遗憾\u0001颜人中":1832622345,"有可能的夜晚\u0001颜人中":1344814341,"很需要\u0001颜人中":1396023850,"孤单心事\u0001颜人中":1361988914,"下一个天亮\u0001颜人中":1958150862,"某年某月某天\u0001颜人中":1454723856,"My love\u0001颜人中":1493976789,"祝你爱我到天荒地老\u0001颜人中/VaVa毛衍七":1369601580,"你想要的\u0001颜人中":1434309927,"夏夜最后的烟火\u0001颜人中":1482867143,"有些\u0001颜人中":1406649619,"我只能离开\u0001颜人中":1398283847,"晚安\u0001颜人中":1359356908,"嗜好\u0001颜人中":1391891631,"刻在心底的你\u0001虎皮蛋":2147510855,"淤泥pt.2\u0001虎皮蛋":2072669826,"PUA\u0001虎皮蛋/沧桑Cang333/Starling8":2012418249,"轻描淡写\u0001虎皮蛋/Choco/DRODUMANA":1999019262,"细嚼慢咽\u0001虎皮蛋/曲甲/沧桑Cang333":2026586736,"唯一\u0001有三/TizzyT":2627765006,"沦陷\u0001贾格JuggShots":2161222939,"胆小鬼（Shy Girl）\u0001KEST":1974059248,"不断Part2（h3R3 remix）\u0001h3R3":1425898822,"发火\u0001余佳运":1387608205,"圣尼古拉斯的雪天\u0001刘思鉴":1806476169,"梦话\u0001王子为":2046873266,"草履虫\u0001大D(DLyn)":2155792887,"三心二意\u0001刘思鉴":2679050611,"我的爱没前奏\u0001罗森涛":2657699391,"值得\u0001温政贤":2068569529,"曈\u0001刘思鉴":2695954316,"龙卷风摧毁停车场\u0001刘思鉴":2666255059,"死疙瘩Pt.2\u0001绵阳STAR/康熙":2677083656,"你幸福了那我呢\u0001绵阳STAR/柴行敏":2633440436,"小小宇\u0001那奇沃夫/yihuik苡慧":2013742015,"雨季秘密\u0001Show K":2157917506,"无一幸免\u0001高旭":2601594794,"冻结的诺言\u0001高旭":2620095124,"普鲁斯特效应\u0001高旭":2008025628,"不做你的朋友\u0001高旭":1494283005,"公主偏头痛\u0001王子明":2085690443,"清醒梦\u0001高旭/AnsrJ":2079361476,"慢冷\u0001WiFi歪歪/Mikey-18":2110966810,"你抱着我掉眼泪\u0001极品贵公子/1CEKary艾斯凯瑞":2608712871,"迷失的黑夜\u0001吴炳文/sea蕊":1868708210,"失约海2.0\u0001h3R3/吴炳文":2618784698,"独行侠+爱如潮水（remix）\u0001sea蕊/吴炳文":1432968475,"心动\u0001吴炳文":1983763058,"夜色滚烫\u0001叶明净":1889690854,"雨下一整夜\u0001ICE杨长青":2600459552,"都市霓虹\u0001SFNT/TizzyT/有三/HEAT J/Crazy C":2090271489,"天亮就要走\u0001THE-BETA/功夫胖KUNGFU-PEN/陈一豪Clear/Kimmick/INDEcompany":2604902335,"千禧年圣诞最后一夜\u0001Vansdaddy":2657785725,"暴雨\u0001董唧唧":1992698886,"人为财死 鸟为食亡\u0001mac ova seas":1441576958,"丘比特\u0001mac ova seas":1922629725,"My Back\u0001mac ova seas":1411157152,"LET ME LUV U\u0001mac ova seas/付思遥":2085859568,"华语流行金曲2024\u0001Vansdaddy/黄格雷":2635635813,"讴歌\u0001Vansdaddy":2108845007,"我最喜欢冷天气\u0001DeeZoo":2122976910,"文城\u0001Vansdaddy/mac ova seas":2160717922,"寂寞寂寞不好\u0001曹格":1355860112,"Puerto Rico\u0001ZAVIS":2708765349,"Forget it （feat. Mac Ova Seas）\u0001SETI/mac ova seas":2122615322,"昨夜风今宵月\u0001庄淇玟(29#)":2721664430,"杨过\u0001Vinz-T":2720020607,"Know My Name\u0001Vinz-T/MacDiego迪椰果":2725619873,"逃·下部\u0001宫阁":1411560343,"天黑座\u0001余佳运":2112742912,"不对等天体\u0001余佳运":2006151425,"我的问题\u0001余佳运":2158603458,"距离\u0001余佳运":1387607550,"天天\u0001余佳运":1440148562,"最好的都给你\u0001余佳运":1845651956,"再一起\u0001余佳运":424496769,"我想\u0001余佳运":407435011,"九月底\u0001余佳运":1325711261,"和你\u0001余佳运":420401511,"暗流\u0001石凯/万妮达Vinida Weng":2610610209,"解药\u0001YangYang":2018745821,"裂缝\u0001刘兆宇/YangYang":2012480599,"错觉\u0001YangYang":2085703370,"Loft\u0001YangYang":2009011358,"透明轨迹\u0001YangYang":1893609688,"我转身时最爱你\u0001YangYang":1982969881,"关机又关机\u0001YangYang":1811408619,"哎呦喂\u0001YangYang":1486763122,"小说\u0001Aioz":2060240725,"Darling\u0001Aioz":2649237578,"祝她越来越好\u0001Aioz":2061621151,"10.21\u0001Aioz":1806094942,"渐渐忘记\u0001Aioz/江楠":2073461553,"害怕失去你\u0001Aioz/YangYang":1982987386,"怎么交代\u0001Aioz/YangYang":2041981130,"双鱼座&\u0001Aioz":2008015051,"脏鸽子\u0001Aioz/Kevin罗凯文":2677394317,"杰尼龟\u0001Aioz":1960307795,"雨越下越难听\u0001Aioz":1951314926,"泪汪汪\u0001YangYang/Aioz":2009011359,"是想你的声音啊2024\u0001制造热搜/果妹/江偌绮（傲七爷）/Aioz":2163953992,"22秒\u0001Aioz":2100557091,"COCO\u0001Aioz/Young 7":1436076578,"痛快\u0001Aioz/董唧唧":1426233208,"算了吧\u0001Aioz/张天枢/刘思达":1908049566,"飞鸟和鱼\u0001Aioz/Dobi":2722074811,"summer\u0001keshi":1378192821,"2 soon\u0001keshi":1303019276,"WANTCHU\u0001keshi":2734252246,"Jasmine\u0001蔡徐坤":2733718147,"爱上你算我贱\u0001周汤豪":1929888741,"其实不难\u0001郑润泽":2740531366,"白板\u0001郑润泽":2725509896,"城外\u0001郑润泽":2046186937,"不见不离开\u0001郑润泽/队长":2025186881,"平行线\u0001郑润泽":1983761233,"你\u0001郑润泽":1406083061,"绽放\u0001郑润泽":2025186889,"小胡同\u0001郑润泽":1926623288,"瞬\u0001郑润泽":2063864551,"雨天\u0001郑润泽":2006747976,"夕阳落\u0001BlackTheDevil":2738958771,"填满\u0001余佳运":1387608144,"蓝月亮\u0001BlackTheDevil/K.Zoom钟麒":2157515784,"二十岁的站台\u0001罗言":2156161164,"烟花的台词\u0001罗言":2156162132,"Hello（爱是怪兽）\u0001罗言":2007975568,"Don't worry about me\u0001罗言":2744654728,"我的世界一直下雨\u0001罗言":2156162129,"洛希极限\u0001罗言":2156161163,"小白\u0001郑润泽/罗言":2659260745,"该死的泪\u0001罗言":1961262000,"一半晚安\u0001罗言":2735355114,"后视镜\u0001罗言":2144694164,"红\u0001罗言":1918576268,"魔咒\u0001TINY7":2728155602,"天蝎座pt2\u0001罗言":2744656600,"白色月季\u0001李佳隆/等一下就回家":2617357547,"极乐鸟\u00018bite":2678299672,"世界末日\u0001KANNA BUSH/李佳隆":1449416554,"空白\u0001Pank/罗凯元":2735568414,"别说\u0001KIV":2021120691,"有雨有雨\u0001罗湘骏eiteen":2716407374,"圣诞雪\u0001罗湘骏eiteen":2008920231,"心结\u0001罗湘骏eiteen":2728466764,"海盗和美人鱼\u0001白静晨":2063845980,"左转灯 (1000 Times +1)\u0001派伟俊/mac ova seas":2755710644,"凭什么爱我\u0001TINY7":2755004558,"雨水节拍\u0001ksovii":2113372937,"到时说爱我\u0001step.jad依加":2750926012,"别对我说爱 （pt.2）\u0001Lucdm/Louis 1520":1836839429,"illusion\u0001Louis 1520":2667701841,"BLACKBIRRRD\u0001GALI":3312738881,"KNIFE LUV\u0001CranetheBlue/林姿辰":2150797717,"冬\u0001DRODUMANA/Tayii":2097530600,"底牌\u0001Max李玄/邹沛沛":2120125578,"关于思念\u0001Max李玄":2637730685,"明知故犯\u0001Max李玄":3342319503,"落花\u0001刘思鉴":2130316204,"熊熊烈火\u0001张方钊/刘思鉴":2097223516,"蚂蚁\u0001刘思鉴":2666266723,"昼夜船\u0001刘思鉴":1402551314,"锚\u0001刘思鉴":1994220067,"星河水手\u0001刘思鉴":1976731735,"爱也不爱\u0001刘思鉴":2110010612,"说\u0001刘思鉴/孙盛希":2708887678,"天空天空\u0001刘思鉴":2085441503,"天使\u0001刘思鉴":2085441506,"耻辱柱\u0001刘思鉴":2085441505,"茶花开了\u0001加木":2745490107,"Crush on (Acoustic version)\u0001李浩玮":1424152894,"胎记\u0001刘思鉴":3353447033,"Track Mode\u0001Lil Asian":2112296575,"轮廓\u0001邓裕兴XDar":2752224535,"跟悲伤结了帐\u0001Gareth.T/揽佬SKAI ISYOURGOD":2759426653,"早到的u\u0001Gareth.T":3362088319,"遇上你之前的我\u0001Gareth.T":2143932459,"去北极忘记你\u0001Gareth.T":2601622789,"颜色\u0001Gareth.T":2701139855,"Wet\u0001ayin印/SASIOVERLXRD":3371365502,"其实我会痛\u0001TINY7":3373826727,"favorite\u0001ØZI":3370870513,"彩虹\u0001刘思鉴":2666259631,"单程票\u0001派伟俊":3348254309,"玻璃\u0001Gareth.T":3395949712,"留不住你\u0001ayin印":2709489610,"乡下的老鼠\u0001罗言":3389822009,"Stay With Me Tonight\u0001Nxmad诺曼德/RICOTSOHOT":2114980266,"车窗爱 （Wind Luv.）\u0001Oce For张曦":3376179030,"客客气气 COURTESY\u0001鹤 The Crane":3396606271,"小行星（B612）\u0001Max李玄":3403937037,"你在哪？\u0001elong/Lil Morty":1830805193,"全世界失眠\u0001刘思鉴/沙一汀EL":3419504446,"画殇\u0001刘思鉴":3419504934,"时间零\u0001刘思鉴":3419504839,"无足鸟\u0001ZEBIII/口":3430656741,"坐上北上的列车\u0001方适":3358384569,"这个我爱你没救（Gnasche）\u0001Max李玄":3403936172,"回到你身边 (不插电)\u0001h3R3":3461007770,"有我呢\u0001郭一凡":1400259397,"ON调\u0001吉他张/TOYOKI":3465977477,"悄悄话\u0001刘思鉴/后弦":3419503696,"雪化作泪滴 (Old Tape)\u0001Cheeze/Trazzy/雾明":3455079379,"很怪很怪\u0001周言赫":3446327918,"否极泰来\u0001FAMAS/泰格西":3320464814,"垃圾桶\u0001袁一琦":1893875995,"Baller\u0001Hidoyard":3350601822,"中国热\u0001UDG Records/Hidoyard":3445096691,"莲花\u0001Hidoyard":3416513419,"终于等到花开\u0001Hidoyard":3416514269,"星星\u0001Hidoyard":3452839724,"跪下\u0001江辰":2708139598,"锈 (我们两个都拉过勾)\u0001江辰":2648204040,"伞\u0001江辰":2729390570,"成全\u0001江辰":3462903358,"示弱\u0001Viima/redwhite":3357982528,"软肋\u0001Viima":3463710538};
/* ===== 试听：顶栏喇叭（A 圆钮）+ 小标题行播放条 =====
音源顺序：先 audio/歌名-歌手.mp3，没有再走网易云外链，两边都不行就把这一行标成「暂不可试听」。
规则：同一时刻只播一首；切无声立刻暂停、切回不自动续播；
换一批不动播放；重新抽歌 / 切换心动·情绪模式才停并清空。*/
const SOUND_KEY = 'dada-sound';
let sndOn = localStorage.getItem(SOUND_KEY) !== 'off';
let au = null, auKey = '', auStage = '', auDead = false, auPlan = [], auStep = 0;
/* 本地音源目录：dada-site/歌单歌曲音源/歌名-歌手.扩展名
配音顺序：本地 → 远程前缀 → 网易云外链，都取不到才显示「暂不可试听」 */
const NP_DIR = '歌单歌曲音源';
const NP_EXTS = ['mp3', 'm4a', 'flac', 'wav'];
/* 试听上限：到点自动停、进度归零。本地片段本身就是这个长度，外链整首也会被截在这里 */
const NP_CLIP = 30;
/* 音频文件版本号：换过码率或裁过时长就加 1，浏览器不会拿旧缓存凑数 */
const NP_VER = '102';
/* 远程音源前缀：传到对象存储后把地址填在这里，结尾带 /，例如
'https://dada-1250000000.cos.ap-beijing.myqcloud.com/dada/'
留空则只读本地目录 */
const NP_BASE = '';
function npName(tr, ext){
const clean = s => String(s || '').replace(/[\\\/:*?"<>|]/g, '_');
return encodeURIComponent(clean(tr.t) + '-' + clean(tr.a) + '.' + (ext || NP_EXTS[0]));
}
function npFile(tr, ext){
/* 目录名是中文，整段做 URL 编码，空格、#、& 这类字符也不会把路径截断；
http(s) 下再带个版本号，换过码率后不会被浏览器旧缓存挡住 */
const q = (location.protocol === 'file:') ? '' : ('?v=' + NP_VER);
return NP_DIR + '/' + npName(tr, ext) + q;
}
/* 一首歌的所有可取地址，按优先级排好；播放失败就往后挪一个 */
function npPlan(tr){
const out = [];
NP_EXTS.forEach(e => out.push({stage: 'local', url: npFile(tr, e)}));
if(NP_BASE){
['mp3', 'm4a'].forEach(e => out.push({stage: 'base', url: NP_BASE + npName(tr, e)}));
}
const r = npRemote(tr);
if(r) out.push({stage: 'net163', url: r});
return out;
}
function npRemote(tr){
const id = NID[tr.t + '\u0001' + tr.a];
return id ? 'https://music.163.com/song/media/outer/url?id=' + id + '.mp3' : '';
}
function npFmt(t){
if(!isFinite(t) || t < 0) t = 0;
const m = Math.floor(t / 60), s = Math.floor(t % 60);
return m + ':' + (s < 10 ? '0' : '') + s;
}
function npPaint(){
const fill = document.getElementById('npFill');
const dot  = document.getElementById('npDot');
const tm   = document.getElementById('npTime');
if(!fill || !dot || !tm) return;
/* 试听上限 30 秒：本地片段本来就是 30 秒，外链是整首，这里统一按 30 秒算 */
const raw = au && isFinite(au.duration) && au.duration > 0 ? au.duration : 0;
const d = raw ? Math.min(raw, NP_CLIP) : 0;
const c = au ? Math.min(au.currentTime, NP_CLIP) : 0;
const p = d ? Math.min(1, c / d) : 0;
fill.style.width = (p * 100).toFixed(2) + '%';
dot.style.left  = (p * 100).toFixed(2) + '%';
tm.textContent = npFmt(c) + ' / ' + (d ? npFmt(d) : '--:--');
}
/* 小标题那一行：有声且有歌 → 换成播放条；其余情况（无声 / 空卡）→ 还是 PICKED FOR YOU */
function npSync(){
const play = document.getElementById('nowPlay');
const kick = document.getElementById('nowKicker');
if(!play || !kick) return;
const tr = state.idx >= 0 ? TRACKS[state.idx] : null;
const show = !!(sndOn && tr);
play.hidden = !show;
kick.hidden = show;
if(!show) return;
const key = tr.t + '\u0001' + tr.a;
const mine = !!(au && auKey === key);
play.classList.toggle('is-playing', !!(mine && !au.paused));
play.classList.toggle('is-dead', !!(mine && auDead));
npPaint();
}
function npStop(clear){
if(au){
try{ au.pause(); }catch(e){}
if(clear){
try{ au.removeAttribute('src'); au.load(); }catch(e){}
au = null; auKey = ''; auStage = ''; auDead = false; auPlan = []; auStep = 0;
}
}
const play = document.getElementById('nowPlay');
if(play) play.classList.remove('is-playing');
if(clear) npSync();
}
function npToggle(){
const tr = state.idx >= 0 ? TRACKS[state.idx] : null;
if(!tr || auDead) return;
const key = tr.t + '\u0001' + tr.a;
if(au && auKey === key){
if(au.paused){ const p = au.play(); if(p && p.catch) p.catch(() => {}); }
else au.pause();
return;
}
npStop(true);
auKey = key;
auPlan = npPlan(tr); auStep = 0;
if(!auPlan.length) return;
auStage = auPlan[0].stage; auDead = false;
const a = new Audio();
au = a;
a.preload = 'auto';
function go(){ const p = a.play(); if(p && p.catch) p.catch(() => {}); }
a.addEventListener('playing', () => {
if(au !== a) return;
document.getElementById('nowPlay').classList.add('is-playing');
npPaint();
});
a.addEventListener('pause', () => {
if(au !== a) return;
document.getElementById('nowPlay').classList.remove('is-playing');
});
/* 到 30 秒就掐断：外链是整首，本地片段虽然只有 30 秒，这里兜一层也不吃亏 */
a.addEventListener('timeupdate', () => {
if(au !== a) return;
if(a.currentTime >= NP_CLIP){
try{ a.pause(); a.currentTime = 0; }catch(e){}
document.getElementById('nowPlay').classList.remove('is-playing');
npPaint();
return;
}
npPaint();
});
a.addEventListener('loadedmetadata', () => { if(au === a) npPaint(); });
a.addEventListener('ended', () => {
if(au !== a) return;
document.getElementById('nowPlay').classList.remove('is-playing');
try{ a.currentTime = 0; }catch(e){}
npPaint();
});
a.addEventListener('error', () => {
if(au !== a) return;
/* 这个地址取不到就往后挪一个：本地没文件 → 远程前缀 → 网易云外链 → 都不行标不可试听 */
auStep++;
if(auStep < auPlan.length){
auStage = auPlan[auStep].stage;
a.src = auPlan[auStep].url;
a.load(); go(); return;
}
auDead = true;
try{ a.removeAttribute('src'); a.load(); }catch(e){}
const play = document.getElementById('nowPlay');
if(play){ play.classList.remove('is-playing'); play.classList.add('is-dead'); }
const tm = document.getElementById('npTime');
if(tm) tm.textContent = '暂不可试听';
});
a.src = auPlan[0].url;
a.load();
go();
}
/* 进度条：点一下跳转，按住能拖；还没开始播就先起播 */
function npSeekAt(ev){
const bar = document.getElementById('npBar');
if(!bar) return;
if(!au || !isFinite(au.duration) || !au.duration) return;
const r = bar.getBoundingClientRect();
const p = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
au.currentTime = p * Math.min(au.duration, NP_CLIP);
npPaint();
}
function npBind(){
const bar = document.getElementById('npBar');
const btn = document.getElementById('npBtn');
const sbtn = document.getElementById('sndBtn');
if(btn) btn.addEventListener('click', ev => {
ev.preventDefault(); ev.stopPropagation();
npToggle();
});
if(bar){
let dragging = false;
bar.addEventListener('pointerdown', ev => {
ev.preventDefault();
if(!au || !isFinite(au.duration) || !au.duration){ npToggle(); return; }
dragging = true;
try{ bar.setPointerCapture(ev.pointerId); }catch(e){}
npSeekAt(ev);
});
bar.addEventListener('pointermove', ev => { if(dragging) npSeekAt(ev); });
bar.addEventListener('pointerup', () => { dragging = false; });
bar.addEventListener('pointercancel', () => { dragging = false; });
}
if(sbtn) sbtn.addEventListener('click', ev => {
ev.preventDefault(); ev.stopPropagation();
sndOn = !sndOn;
localStorage.setItem(SOUND_KEY, sndOn ? 'on' : 'off');
npApply();
});
npApply();
}
function npApply(){
document.body.setAttribute('data-sound', sndOn ? 'on' : 'off');
const b = document.getElementById('sndBtn');
if(b) b.setAttribute('aria-label', sndOn ? '切换到无声' : '切换到有声');
if(!sndOn) npStop(false);   /* 只管暂停，进度留着 */
npSync();
}
npBind();
/* ===== 云层背景 ===== */
const amb = $('#ambience');
const actx2d = amb.getContext('2d');
let AW = 0, AH = 0, ADPR = 1, cloudTile = null;
const CLOUD_LAYERS = [];
function makeCloudTile(){
const s = 340;
const c = document.createElement('canvas');
c.width = s; c.height = s;
const g = c.getContext('2d');
for(let i = 0; i < 30; i++){
const x = Math.random() * s, y = Math.random() * s;
const r = 36 + Math.random() * 96;
const a = 0.028 + Math.random() * 0.058;
const grd = g.createRadialGradient(x, y, 0, x, y, r);
grd.addColorStop(0, 'rgba(198,214,236,' + a.toFixed(3) + ')');
grd.addColorStop(1, 'rgba(255,255,255,0)');
g.fillStyle = grd;
/* 无缝平铺：同一个光斑按九宫格再画八份，压在边上的那份把切口补圆。
以前只在 tile 里画一份，光斑被 340px 的边切断，平铺后每隔 340*scale 就是一条
随云一起漂的直角硬边——那正是背景里「在动的线条」 */
for(let dx = -1; dx <= 1; dx++){
for(let dy = -1; dy <= 1; dy++){
g.fillRect(x + dx * s - r, y + dy * s - r, r * 2, r * 2);
}
}
}
return c;
}
const isSmallScreen = () => window.matchMedia('(max-width:820px)').matches || window.matchMedia('(pointer:coarse)').matches;
function sizeAmb(){
/* 手机上降到 1 倍像素，绘制量少一半以上；桌面保留 1.6 倍细腻度 */
ADPR = isSmallScreen() ? 1 : Math.min(1.6, window.devicePixelRatio || 1);
/* 固定层：画布只要一屏，跟着视口走；比原先 1.5 屏少画三分之一，滚动时也不动 */
/* 用锁定的尺寸而不是实时 innerHeight：画布和 CSS 盒子必须一一对应，
否则工具条一收放画布就被拉伸，云看着像在错位滑动 */
AW = bgVW || window.innerWidth;
AH = bgVH || Math.round(window.innerHeight);
amb.width = Math.round(AW * ADPR);
amb.height = Math.round(AH * ADPR);
actx2d.setTransform(ADPR, 0, 0, ADPR, 0, 0);
}
/* 每层用 pattern 平铺，一帧只做 3 次整屏填充，比逐个 drawImage 快一个数量级 */
function initClouds(){
cloudTile = makeCloudTile();
CLOUD_LAYERS.length = 0;
[
{sc:2.8, sx:0.0038, sy:0.0022, a:1},
{sc:4.1, sx:-0.0024, sy:0.0038, a:0.72},
{sc:1.9, sx:0.0062, sy:-0.0030, a:0.55}
].forEach(L => {
L.pat = actx2d.createPattern(cloudTile, 'repeat');
L.m = new DOMMatrix();
CLOUD_LAYERS.push(L);
});
}
/* 锁定背景层高度：只在宽度变化时重算，避免手机地址栏伸缩导致画面跳动错位 */
var bgLockW = 0, bgVW = 0, bgVH = 0;
function lockBg(){
const w = window.innerWidth;
const vh = Math.round(window.innerHeight) + 160;
/* 宽度变了（转屏 / 换设备）必须重算；高度只在变化很大时才重算。
微信底部工具条收放会把 innerHeight 改掉几十 px，这点差值直接忽略，
背景就不会跟着重排、也不会被重新 cover 缩放 */
if(bgVW && w === bgVW && Math.abs(vh - bgVH) < 260) return;
bgVW = w;
bgVH = vh;
const root = document.documentElement.style;
root.setProperty('--bgvw', bgVW + 'px');
root.setProperty('--bgvh', bgVH + 'px');
root.setProperty('--bg-h', bgVH + 'px');
sizeAmb();
drawClouds(lastDrawT || 0);
}
let themeInk = 'rgba(255,255,255,.55)';
function drawClouds(t){
actx2d.setTransform(1, 0, 0, 1, 0, 0);
actx2d.clearRect(0, 0, amb.width, amb.height);
if(!CLOUD_LAYERS.length || !cloudTile) return;
for(const L of CLOUD_LAYERS){
const tw = cloudTile.width * L.sc, th = cloudTile.height * L.sc;
let ox = (t * L.sx) % tw; if(ox < 0) ox += tw;
let oy = (t * L.sy) % th; if(oy < 0) oy += th;
L.m.a = ADPR * L.sc; L.m.b = 0; L.m.c = 0; L.m.d = ADPR * L.sc;
L.m.e = ox * ADPR; L.m.f = oy * ADPR;
L.pat.setTransform(L.m);
actx2d.globalAlpha = L.a;
actx2d.fillStyle = L.pat;
actx2d.fillRect(0, 0, amb.width, amb.height);
}
actx2d.globalAlpha = 1;
}
/* ===== 列表渲染 ===== */
function pool(){
return TRACKS.filter(r => {
if(state.tag !== '全部' && r.g !== state.tag) return false;
/* 情绪与曲风、歌手互斥：选了情绪，另两项在 setMood 里已被清成「全部」 */
if(state.mood !== '全部' && r.m !== state.mood) return false;
if(state.artist !== '全部' && r.a.split('/').map(s => s.trim()).indexOf(state.artist) < 0) return false;
if(state.query){
const q = state.query.toLowerCase();
if((r.t + r.a + r.al).toLowerCase().indexOf(q) < 0) return false;
}
return true;
});
}
/* 抽一批：洗牌只认 state.seed，同一个种子 + 同一个池子永远洗出同一批。
所以点「随机」、切曲风、切歌手、切全部再切回来，看到的都是这一批；换种子才换内容 */
function batchKey(arr){
return arr.map(function(r){ return r.t + '\u0001' + r.a; }).join('\u0002');
}
/* 定种随机：mulberry32，同一个种子给出同一串数 */
function seededRandom(seed){
let a = seed >>> 0;
return function(){
a = (a + 0x6D2B79F5) >>> 0;
let t = Math.imul(a ^ (a >>> 15), 1 | a);
t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
}
function shuffleBatch(){
const p = pool().slice();
const rnd = seededRandom(state.seed);
for(let i = p.length - 1; i > 0; i--){
const j = Math.floor(rnd() * (i + 1));
const tmp = p[i]; p[i] = p[j]; p[j] = tmp;
}
state.batch = p.slice(0, 20);
}
/* 「换一批」：换名字，所有分类的批次一起更新 */
function reseed(){
state.seed = (Math.random() * 2147483647) | 0;
}
/* 歌手栏：当前所在歌手的那颗 chip 保持常亮呼吸；回到列表则回到筛选的歌手 */
function markArtistChip(){
const av = document.getElementById('artistView');
const cur = (av && !av.hidden)
? (avState.name || '')
: (state.artist && state.artist !== '全部' ? state.artist : '');
Array.prototype.forEach.call(document.querySelectorAll('#artistChips [data-artist]'), function(b){
b.classList.toggle('on', !!cur && b.getAttribute('data-artist') === cur);
});
}
/* 进歌手页时把当前这位歌手滑进视野：本来就在视野里就一点都不动 */
function revealArtistChip(name){
const box = document.getElementById('artistChips');
if(!box || !name) return;
const el = box.querySelector('[data-artist="' + String(name).replace(/"/g, '\\"') + '"]');
if(!el) return;
const b = box.getBoundingClientRect(), r = el.getBoundingClientRect(), pad = 12;
if(r.left < b.left + pad) box.scrollLeft += (r.left - b.left) - pad;
else if(r.right > b.right - pad) box.scrollLeft += (r.right - b.right) + pad;
}
/* 曲风那一行：歌手页里数字换成「这位歌手名下有几首」，0 首的灰掉 */
function renderTagChips(){
const tMap = {};
TRACKS.forEach(r => { tMap[r.g] = (tMap[r.g] || 0) + 1; });
const tKeys = Object.keys(tMap).sort((x, y) => tMap[y] - tMap[x]);
/* 歌手页里高亮的是歌手页自己的曲风前提，不是全局筛选 */
const avOpen = document.body.classList.contains('artist-open');
const tagCur = (typeof avState !== 'undefined' && avOpen) ? avState.tag : state.tag;
let avCnt = null;
if(avOpen && avState.name){
avCnt = {};
TRACKS.forEach(r => {
if(splitArtists(r.a).indexOf(avState.name) < 0) return;
avCnt[r.g] = (avCnt[r.g] || 0) + 1;
});
}
let th = '';
tKeys.forEach(t => {
const n = avCnt ? (avCnt[t] || 0) : tMap[t];
const off = !!(avCnt && !n);
th += '<button class="chip ' + (tagCur === t ? 'on ' : '') + (off ? 'is-off' : '') +
'" data-tag="' + esc(t) + '"' + (off ? ' disabled aria-disabled="true"' : '') +
'><span>' + esc(t) + '</span><b>' + n + '</b></button>';
});
$('#tagChips').innerHTML = th;
$('#statTags').textContent = tKeys.length;
const tagLab = $('#tagLabel');
if(tagLab){
tagLab.textContent = '曲风';
tagLab.classList.remove('back');
tagLab.title = '';
}
syncFiltersPin();
}
/* 歌手栏横向滚动：只改 scrollLeft，不重排 DOM。260ms 缓出，
把某个名字送到最左（=「居首」）时，整排名字跟着一起滑过去 */
function acScrollTo(x){
const box = $('#artistChips');
if(!box) return;
const max = Math.max(0, box.scrollWidth - box.clientWidth);
const to = Math.max(0, Math.min(max, Math.round(x)));
const from = box.scrollLeft;
if(box.__acRaf){ cancelAnimationFrame(box.__acRaf); box.__acRaf = 0; }
if(Math.abs(to - from) < 1) return;
const t0 = performance.now(), D = 260;
function step(t){
const k = Math.min(1, (t - t0) / D);
const e = 1 - Math.pow(1 - k, 3);
box.scrollLeft = from + (to - from) * e;
box.__acRaf = k < 1 ? requestAnimationFrame(step) : 0;
}
box.__acRaf = requestAnimationFrame(step);
}
/* 让某个名字贴到歌手栏最左；name 为空就回到进歌手页之前那一格 */
function acFocus(name){
const box = $('#artistChips');
if(!box) return;
if(!name){ acScrollTo(artistListScroll); return; }
const el = box.querySelector('[data-artist="' + String(name).replace(/"/g, '\\"') + '"]');
if(!el){ acScrollTo(0); return; }
const pad = parseFloat(getComputedStyle(box).paddingLeft) || 0;
acScrollTo(box.scrollLeft + (el.getBoundingClientRect().left - box.getBoundingClientRect().left) - pad);
}
/* 尾部补一段空白：不补的话最右边那几位名字永远滑不到最左 */
function acTail(){
const box = $('#artistChips');
if(!box) return;
const chips = box.querySelectorAll('[data-artist]');
let tail = box.querySelector('.ac-tail');
if(!tail){ tail = document.createElement('i'); tail.className = 'ac-tail'; box.appendChild(tail); }
const last = chips[chips.length - 1];
tail.style.width = Math.max(0, box.clientWidth - (last ? last.offsetWidth : 60) - 8) + 'px';
}
/* 歌手那一行：收录所有歌手，数量多的在前，同数量按拼音。
歌手页里点谁就把谁滚到最左，DOM 顺序永远不动 */
function renderArtistChips(){
const aMap = {};
TRACKS.forEach(r => {
r.a.split('/').forEach(n => {
n = n.trim();
if(n) aMap[n] = (aMap[n] || 0) + 1;
});
});
const aKeys = Object.keys(aMap).sort((x, y) => aMap[y] - aMap[x] || x.localeCompare(y, 'zh'));
const avOpen = document.body.classList.contains('artist-open');
const avNow = avOpen ? (avState.name || '') : '';
let sh = '';
aKeys.forEach(a => {
sh += '<button class="chip ' + (state.artist === a ? 'on' : '') + '" data-artist="' + esc(a) + '">' +
'<span>' + esc(a) + '</span><b>' + aMap[a] + '</b></button>';
});
const acEl = $('#artistChips');
const acLeft = acEl ? acEl.scrollLeft : 0;
acEl.innerHTML = sh;
acTail();
/* 重新渲染后当前这位要重新贴到最左；在列表页就还原刚才那一格 */
if(avNow) acFocus(avNow); else if(acEl) acEl.scrollLeft = acLeft;
$('#statTotal').textContent = TRACKS.length;
markArtistChip();
}
function renderChips(){
renderTagChips();
renderArtistChips();
renderMoodChips();
}
/* 进出歌手页只动这一行的滚动位置，不重建 200 多颗 chip：
进页 / 页内换人 → 被点的那位滑到最左；回列表 → 滑回进页前那一格 */
function setArtistRow(name){
const box = $('#artistChips');
if(!box) return;
markArtistChip();
acTail();
acFocus(name || '');
}
/* 只改「亮不亮」，不重建 DOM：每次重绘列表 / 歌手页后都拿真实筛选校对一遍，
免得某条路径漏了 renderChips，出现「筛了但 chip 不亮」 */
function paintTagChips(){
const avOn = document.body.classList.contains('artist-open');
const cur = avOn ? (avState && avState.tag) : state.tag;
Array.prototype.forEach.call(document.querySelectorAll('#tagChips [data-tag]'), function(b){
b.classList.toggle('on', !!cur && b.getAttribute('data-tag') === cur);
});
paintMoodChips();
}
/* 情绪栏的亮暗：跟曲风那条一样，只刷亮不重建 */
function paintMoodChips(){
Array.prototype.forEach.call(document.querySelectorAll('#moodChips [data-mood]'), function(b){
b.classList.toggle('on', b.getAttribute('data-mood') === state.mood);
});
}
/* 按 8 类把情绪 chips 建出来，数量现算 */
function renderMoodChips(){
const box = $('#moodChips');
if(!box) return;
const cnt = {};
TRACKS.forEach(function(r){ cnt[r.m] = (cnt[r.m] || 0) + 1; });
const keys = MOOD_ORDER.filter(function(k){ return cnt[k]; });
Object.keys(cnt).forEach(function(k){ if(keys.indexOf(k) < 0) keys.push(k); });
let h = '';
keys.forEach(function(k){
h += '<button class="chip ' + (state.mood === k ? 'on ' : '') + '" data-mood="' + k + '">' +
'<span>' + k + '</span><b>' + cnt[k] + '</b></button>';
});
box.innerHTML = h;
const tail = document.createElement('i');
tail.className = 'ac-tail';
box.appendChild(tail);
}
/* ===== 换栏：曲风+歌手 ↔ 情绪，先淡出再换、然后淡入 =====
两套行高度在 390 / 320 / 宽屏都对齐，所以只动透明度 + 2px 位移，固定栏高度不参与；
token 保证连点 / 进页退页交替时只有最后一次生效 */
var filtersFadeToken = 0;
function swapFilters(apply){
const fil = document.querySelector('.filters');
if(!fil){ apply(); return; }
const t = ++filtersFadeToken;
fil.classList.add('is-fading');
setTimeout(function(){
if(t !== filtersFadeToken) return;
apply();
requestAnimationFrame(function(){
if(t !== filtersFadeToken) return;
fil.classList.remove('is-fading');
});
}, 170);
}
window.swapFilters = swapFilters;
/* ===== 模式切换：心动 ↔ 情绪 ===== */
function setMode(mode){
const m = mode === 'mood' ? 'mood' : 'heart';
if(state.mode === m) return;
state.mode = m;
document.body.setAttribute('data-mode', m);
/* 情绪退场先把状态清掉，再淡出换栏、重洗批次，免得抽到上一池的歌 */
if(m !== 'mood') state.mood = '全部';
/* 歌手页里没有情绪栏：在歌手页切模式只记状态，等退回列表再换行 */
const moodOn = m === 'mood' && !document.body.classList.contains('artist-open');
swapFilters(function(){
const fil = document.querySelector('.filters');
if(fil) fil.classList.toggle('mood-on', moodOn);
if(m === 'mood') renderMoodChips(); else paintMoodChips();
});
/* 换模式先把卡片清空：封面回 ♪、标题换成模式名、副标题空、列表高亮和选中框一起摘掉 */
if(typeof npStop === 'function') npStop(true);
state.idx = -1;
state.batch = state.batch || [];
setNow();
if(typeof setActiveRow === 'function') setActiveRow();
/* 池子变了（情绪退场）就按当前池重洗，别拿上一池的批次去抽 */
if(typeof shuffleBatch === 'function') shuffleBatch();
renderList();
syncFiltersPin();
if(window.dispatchEvent) window.dispatchEvent(new Event('resize'));
}
window.setMode = setMode;
/* 选情绪：单选，再点同一颗就取消；选了情绪就把曲风、歌手清回「全部」（互斥，不叠加） */
function setMood(k){
const next = state.mood === k ? '全部' : k;
state.mood = next;
if(next !== '全部'){
state.tag = '全部';
state.artist = '全部';
renderTagChips();
if(typeof renderArtistChips === 'function') renderArtistChips();
}
/* 情绪换了池子：重洗这一批，抽歌 / 列表都只在这个情绪里 */
if(typeof shuffleBatch === 'function') shuffleBatch();
renderList();
paintMoodChips();
/* 选中的那颗滚进视野：情绪条一屏放不下 8 类，别让高亮躲在屏幕外 */
if(next !== '全部'){
const box = $('#moodChips');
const b = box && box.querySelector('[data-mood="' + next + '"]');
if(box && b){
const to = b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2;
if(box.scrollTo) box.scrollTo({left: Math.max(0, to), behavior: 'smooth'});
else box.scrollLeft = Math.max(0, to);
}
}
syncFiltersPin();
if(typeof toListHome === 'function') toListHome();
}
window.setMood = setMood;
/* 曲风 / 歌手被选中时曲风栏吸在顶端，取消筛选就还回页面里 */
function syncFiltersPin(){
const on = state.tag !== '全部' || state.artist !== '全部' || state.mood !== '全部';
if(document.body.classList.contains('filters-on') === on) return;
const sy = scTop();
document.body.classList.toggle('filters-on', on);
if(window.__dadaSyncOffsets) window.__dadaSyncOffsets();
if(Math.abs(scTop() - sy) > 1) scTo(sy);
}
var listPainted = false;
/* 换一批时让新歌单像抽卡一样逐条弹出来，只作用那一次重绘 */
var batchIn = false;
function isFiltered(){
return state.tag !== '全部' || state.artist !== '全部' || state.mood !== '全部' || !!state.query;
}
function byAlbum(x, y){
return String(x.al || '').localeCompare(String(y.al || ''), 'zh') ||
x.a.localeCompare(y.a, 'zh') ||
x.t.localeCompare(y.t, 'zh');
}
/* 歌名拼音排序键：优先用构建期生成的 SONG_PY */
function songKey(r){
const k = SONG_PY[r.t + '\u0001' + r.a];
if(k) return k;
const s = String(r.t || '').trim();
const c = s.charAt(0).toUpperCase();
return (/^[A-Z]$/.test(c) ? c : '#') + '|' + s.toLowerCase();
}
function songLetter(r){
return String(songKey(r)).split('|')[0] || '#';
}
/* 三榜综合分：热歌榜 200 首权重 .45，飙升榜 100 首 .35，新歌榜 100 首 .20 */
function chartScore(r){
const c = (typeof SONG_CHART === 'object' && SONG_CHART[r.t + '\u0001' + r.a]) || null;
if(!c) return 0;
const part = (v, N, w) => v ? w * (1 - (v - 1) / N) : 0;
return part(c[2], 200, 0.45) + part(c[1], 100, 0.35) + part(c[0], 100, 0.20);
}
/* 网易云热度分：先看新歌榜/飙升榜/热歌榜，榜外的再用 popularity、搜索相关度、歌手页名次兜底 */
function hotScore(r){
const k = r.t + '\u0001' + r.a;
const cs = chartScore(r);
if(cs > 0) return 500000 + cs * 1000;   /* 上榜的一律排在榜外之前，榜内按综合分 */
const p = (typeof SONG_HOT === 'object' && SONG_HOT[k]) || 0;
const rk = (typeof SONG_RANK === 'object' && SONG_RANK[k] != null) ? SONG_RANK[k] : 6;
let ar = 0;
if(typeof SONG_ART_HOT === 'object'){
splitArtists(r.a).some(n => {
const v = SONG_ART_HOT[n + '\u0001' + r.t];
if(v != null){ ar = 58 - v; return true; }
return false;
});
}
return p * 1000 + (6 - rk) * 60 + ar;
}
function byHot(x, y){
const d = hotScore(y) - hotScore(x);
if(d) return d;
/* 同热度：按歌名首字母/数字顺序，再按拼音 */
const kx = songKey(x), ky = songKey(y);
if(kx !== ky) return kx < ky ? -1 : 1;
return TRACKS.indexOf(x) - TRACKS.indexOf(y);
}
function escA(s){
return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
/* 合作歌手按 / 拆开，前后每个都能单独点 */
function splitArtists(s){
return String(s || '').split('/').map(x => x.trim()).filter(Boolean);
}
/* 封面地址：打包版把网易云封面存成本地 covers/<图片ID>.jpg，运行时由 URL 直接推出路径；
本地没图时回落到 126 CDN（带尺寸参数）。__DADA_LOCAL_COVERS 由 build_site.py 打开 */
window.__DADA_LOCAL_COVERS = true;
function coverRemote(p, size){
if(!p || p.indexOf('covers/') === 0) return '';
return p + '?param=' + size + 'y' + size;
}
function coverURL(p, size){
if(!p) return '';
if(p.indexOf('covers/') === 0) return p;
const m = /(\d{6,})\.(?:jpe?g|png|webp)$/i.exec(p.split('?')[0]);
if(m && window.__DADA_LOCAL_COVERS){
/* 列表行/卡片只有 34~52px，走 128px 缩略图：一张约 3KB，原图约 22KB */
if(size && size <= 200) return 'covers/t/' + m[1] + '.jpg';
return 'covers/' + m[1] + '.jpg';
}
return p + '?param=' + size + 'y' + size;
}
/* 列表封面：优先本地图，加载失败退回网易云原图，再失败才留给渐变底色 */
function coverImgTag(p, size){
const local = coverURL(p, size), remote = coverRemote(p, size);
const big = window.__DADA_LOCAL_COVERS ? coverURL(p, 1200) : '';
const fb = (big && big !== local) ? ' data-b="' + big + '"' : '';
const fo = (remote && remote !== local) ? ' data-o="' + remote + '"' : '';
return '<img class="cv" src="' + local + '"' + fb + fo +
' alt="" loading="lazy" decoding="async"' +
' onerror="if(this.dataset.b&&!this.dataset.fb){this.dataset.fb=1;this.src=this.dataset.b}' +
'else if(this.dataset.o&&!this.dataset.fo){this.dataset.fo=1;this.src=this.dataset.o}else{this.remove()}">';
}
/* 单行渲染：歌手 / 专辑 可点，跳歌手页；focusIdx 用于进专辑页后点亮刚才点的那首 */
function rowHTML(r, delay, focusIdx, no){
const i = TRACKS.indexOf(r);
const on = i === state.idx;
const focus = focusIdx != null && i === focusIdx;
return '<li class="row' + (on ? ' active' : '') + (focus ? ' focus' : '') + '" data-i="' + i + '" data-l="' + songLetter(r) + '" style="animation-delay:' + delay + 'ms">' +
'<span class="r-no">' + (no == null ? '' : no) + '</span>' +
'<span class="cover" style="background:linear-gradient(145deg,' + r.c1 + ',' + r.c2 + ')">' +
'<span class="ch">' + r.ch + '</span>' +
(r.pic ? coverImgTag(r.pic, 140) : '') +
'</span>' +
'<span class="r-main">' +
'<span class="r-title">' + esc(r.t) + '</span>' +
'<span class="r-sub">' +
splitArtists(r.a).map(n => '<span class="lnk" data-a="' + escA(n) + '">' + esc(n) + '</span>').join('<span class="sep">/</span>') +
'<span class="sep">·</span>' +
'<span class="lnk" data-al="' + escA(r.al) + '" data-owner="' + escA(splitArtists(r.a)[0] || r.a) + '">' + esc(r.al) + '</span>' +
'</span>' +
'</span>' +
'<button class="r-tag" data-tag-of="' + r.g + '"><span>' + r.g + '</span></button>' +
'</li>';
}
/* ===== 歌手页 ===== */
var artistReturnY = 0;
/* 歌手页里换过的歌手，按顺序压在这里：「‹」先逐级退回上一位，退回列表要等栈空了 */
var avStack = [];
/* 歌手页里改过曲风，列表就跟着变：退回列表时要重排一次 */
var artistTagDirty = false;
/* 列表页里歌手栏滑到哪儿了（退出歌手页时滑回原处） */
var artistListScroll = 0;
var avState = { name: '', album: '', mode: 'album', focus: null, tag: '全部', shuff: null, lastShuff: null };
/* 抽中之后整张列表重排：抽中的那首固定第一，其余随机打散（老虎机落格后的一叠）
只存索引顺序，data-i 仍是 TRACKS 下标，点击/高亮照旧 */
function slotShuffle(lead){
const ids = artistTracks().map(r => TRACKS.indexOf(r)).filter(x => x >= 0 && x !== lead);
for(let k = ids.length - 1; k > 0; k--){
const j = Math.floor(Math.random() * (k + 1));
const t = ids[k]; ids[k] = ids[j]; ids[j] = t;
}
return [lead].concat(ids);
}
/* 歌手页里的曲风筛选：只在这位歌手名下筛，不动全局筛选 */
function artistTracks(){
return TRACKS.filter(r => splitArtists(r.a).indexOf(avState.name) >= 0
&& (!avState.tag || avState.tag === '全部' || r.g === avState.tag));
}
/* 曲目数量用罗马数字：1→I、4→IV、14→XIV */
function roman(n){
const unit = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
let out = '', v = Math.max(1, Math.round(n || 0));
for(const [num, sym] of unit){ while(v >= num){ out += sym; v -= num; } }
return out || 'I';
}
function renderArtist(focusAlbum, opts){
paintTagChips();   /* 曲风栏的高亮按 avState.tag 校对，别跟歌手页的筛选脱节 */
const mine = artistTracks();
const albSet = new Set(mine.map(r => r.al));
$('#avCount').textContent = mine.length + ' 首·' + albSet.size + ' 张专辑';
const bA = $('#avModeAlbum'), bH = $('#avModeHot');
if(bA) bA.classList.toggle('on', avState.mode === 'album');
/* 抽中后列表是打乱的，就不算「按热度」了：这颗键随之熄灭，点一下才回到热度序 */
if(bH) bH.classList.toggle('on', avState.mode === 'hot' && !avState.shuff);
/* 歌手页左上角的「‹」常显：回到跳进歌手页之前的那一屏（滚动位置由 closeArtist 还原） */
const avBackBtn = $('#avBack');
if(avBackBtn){
avBackBtn.hidden = false;
avBackBtn.disabled = false;
}
let html = '';
const fx = (avState.focus == null || avState.focus < 0) ? null : avState.focus;
let avNo = 0;
const avRow = r => rowHTML(r, 0, fx, ++avNo);
if(!mine.length){
/* 这位歌手名下没有当前曲风的歌：给一句说明，点同一颗曲风再点一次即可取消 */
html = '<li class="av-empty">这位歌手没有「' + esc(avState.tag || '') + '」的歌<br><span>再点一次那颗曲风就回来</span></li>';
} else if(avState.mode === 'album'){
const groups = {};
mine.slice().sort(byAlbum).forEach(r => { const k = r.al || '未分类'; (groups[k] = groups[k] || []).push(r); });
/* 专辑按发行时间倒序：最新的在上，没有时间记录的沉到最后 */
const order = Object.keys(groups).sort((a, b) => {
const ta = ALBUM_TIME[a] || 0, tb = ALBUM_TIME[b] || 0;
if(ta !== tb) return tb - ta;
return a.localeCompare(b, 'zh');
});
/* 专辑模式只看专辑：一行一张（封面 + 专辑名 + 发行年月 + 曲目数），点开才弹出里面的歌 */
html = order.map(al => {
const g0 = groups[al];
const pic = (g0.find(r => r.pic) || {}).pic || '';
const c1 = g0[0].c1, c2 = g0[0].c2;
const ts = (typeof ALBUM_TIME === 'object' && ALBUM_TIME[al]) ? new Date(ALBUM_TIME[al]) : null;
const yr = ts ? (ts.getFullYear() + '.' + String(ts.getMonth() + 1).padStart(2, '0')) : '';
return '<li class="alb-card" data-alb="' + escA(al) + '">' +
'<span class="alb-no" aria-hidden="true"></span>' +
'<button class="alb-cvb" data-albcv="' + escA(al) + '" aria-label="查看《' + escA(al) + '》里的歌">' +
'<span class="alb-cv-bg" style="background:linear-gradient(145deg,' + c1 + ',' + c2 + ')"></span>' +
(pic ? coverImgTag(pic, 160) : '') +
'</button>' +
'<span class="alb-card-tx">' +
'<span class="alb-card-t">' + esc(al) + '</span>' +
(yr ? '<span class="alb-card-n">' + yr + '</span>' : '') +
'</span>' +
'<span class="alb-cnt"><b>' + roman(g0.length) + '</b> 首</span>' +
'</li>';
}).join('');
} else {
/* 按热度：优先用网易云歌手页（热门 50 首）的顺序，未收录的用热度分兜底 */
const hk = r => r.t + '\u0001' + r.a;
const ak = r => avState.name + '\u0001' + r.t;
const ap = r => (typeof SONG_ART_HOT === 'object' && SONG_ART_HOT[ak(r)] != null) ? SONG_ART_HOT[ak(r)] : 999;
const hp = r => (typeof SONG_HOT === 'object' && SONG_HOT[hk(r)]) || 0;
const hr = r => (typeof SONG_RANK === 'object' && SONG_RANK[hk(r)] != null) ? SONG_RANK[hk(r)] : 9;
/* 抽中过一次就按打乱后的顺序排：抽中的那首在第一位，其余跟着 shuffle 走 */
const sh = (avState.shuff && avState.shuff.length) ? avState.shuff : null;
if(sh){
const rank = new Map();
sh.forEach((ix, k) => rank.set(ix, k));
html = mine.slice()
.sort((x, y) => {
const rx = rank.has(TRACKS.indexOf(x)) ? rank.get(TRACKS.indexOf(x)) : 1e9;
const ry = rank.has(TRACKS.indexOf(y)) ? rank.get(TRACKS.indexOf(y)) : 1e9;
return (rx - ry) || (TRACKS.indexOf(x) - TRACKS.indexOf(y));
})
.map(avRow).join('');
} else {
html = mine.slice()
.sort((x, y) => (ap(x) - ap(y)) || (hp(y) - hp(x)) || (hr(x) - hr(y)) || (TRACKS.indexOf(x) - TRACKS.indexOf(y)))
.map(avRow).join('');
}
}
$('#avList').innerHTML = html;
$('#avList').classList.toggle('alb-grid', avState.mode === 'album');
/* 歌少到撑不满一屏（大约 5 首以内）时把列表按住，下拉也不会动 */
const psFix = document.getElementById('paneScroll');
const avFix = document.getElementById('artistView');
const ulFix = document.getElementById('avList');
if(psFix && ulFix){
const shortList = ulFix.scrollHeight + 8 < psFix.clientHeight;
psFix.classList.toggle('no-scroll', shortList);
if(avFix) avFix.classList.toggle('short', shortList);
}
if(opts && opts.noScroll) return;   /* 从列表跳进来时由 openArtist 统一定位 */
if(focusAlbum){
const target = Array.from(document.querySelectorAll('#avList .alb-card[data-alb]'))
.find(g => g.getAttribute('data-alb') === focusAlbum);
if(target){
/* 手机上曲风栏吸在顶部：落点要么让曲风栏刚贴顶，要么让这张专辑露在它下面，取更靠后的那个 */
const fil = document.querySelector('.filters'), av = document.getElementById('artistView');
const tb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb')) || 60;
const mobile = window.matchMedia('(max-width:520px)').matches;
if(mobile && fil && av){
scTo(absTop(target) - 8);
} else {
scTo(absTop(target) - 18);
}
return;
}
}
scrollContentTop(contentAnchor());
}/* 点曲风 / 歌手后的统一落点：让「曲风」那一行停在吸顶栏下面，位置固定不漂 */
function contentAnchor(){
const lab = $('#tagLabel');
return (lab && lab.closest('.f-row')) || $('#list');
}
function scrollContentTop(el){
/* 面板钉在滚动区外面：回列表头 = 固定区吸住的位置，不是页面 0 */
toListHome('smooth');
}
/* 曲风栏吸顶 + 随机曲目栏上收：动的是布局高度，所以同步补偿滚动量，画面不跳 */
(function(){
const fil = document.querySelector('.filters');
const topbar = document.querySelector('.topbar');
if(!fil) return;
let tucked = false, raf = 0, lastY = 0, tuckAt = 0;
/* 缓存吸顶位置：滚动里不再每帧读样式，往上拉不卡 */
let tbPx = 60;
const mqMobile = window.matchMedia('(max-width:520px)');
let isMobile = mqMobile.matches;
/* 吸附那两块（心动卡 + 随机曲目）的高度缓存：滚动热路径只读缓存，不量 DOM */
let nvCache = -1, nhCache = -1;
/* 整块吸附：.pin 的高度（= 白线的 y）和它在文档里的位置，都缓存，滚动时不量 DOM */
var pinRef = null, pinHCache = -1, pinDocTop = -1, pinStuck = false, pinTbPx = 18;
var pinSentInEl = null, pinMtPx = 64;
/* v95：胶囊下沿到内容的空档，单一来源 = :root 的 --gph（v94 删小手带后从 18 收到 6） */
function tbGap(){
var g = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gph'));
return isFinite(g) ? g : 6;
}
function syncOffsets(){
/* v98/v99：胶囊和「头像 + Dada · 歌单」都跟随页面一起滚走，屏幕顶上没有要让位的东西，
所以 --tbh（胶囊底）和 --tbhp（吸住时让出的顶带）恒为 0：
吸住的整块直接从 0 开始，顶带盖层 / 玻璃顶边 / 白线全部跟着塌到 0。
原来的 bar-hidden / grip-drag 自愈逻辑随小手一起删掉了 */
tbPx = 0;
document.documentElement.style.setProperty('--tbh', '0px');
document.documentElement.style.setProperty('--tbhp', '0px');
document.documentElement.style.setProperty('--tb', '0px');
document.documentElement.style.setProperty('--tb', tbPx + 'px');
document.documentElement.style.setProperty('--fh', Math.round(fil.offsetHeight) + 'px');
/* 选中曲风 / 歌手后曲风栏自己吸顶，下面几块要整块让到它下面 */
const pinF = document.body.classList.contains('filters-on');
const filH = Math.round(fil.offsetHeight);
document.documentElement.style.setProperty('--fstop', '0px');
/* 标题栏的吸顶位置：曲风栏自己钉着就排在它下面，否则自己从胶囊底下起
后者要往上补一块等高的底，把 0 到胶囊底那段盖住，滚动内容才不会从缝里透出来 */
/* 面板整块钉住，标题栏不再需要往上补一块底 */
document.documentElement.style.setProperty('--htop', '0px');
document.documentElement.style.setProperty('--hext', '0px');
document.body.classList.remove('headext');
/* 列表头也跟着钉住，字母条要排到它下面，所以高度也记一份 */
const headEl = document.querySelector('.list-head');
const headOn = headEl && getComputedStyle(headEl).display !== 'none';
document.documentElement.style.setProperty('--headh', Math.round(headOn ? headEl.offsetHeight : 0) + 'px');
/* 心动卡的实际高度：歌手页里随机曲目要贴着它吸顶，落点也要让出这块
收起状态下量到的是 0，别拿它去覆盖吸顶偏移 */
const nowCard = document.querySelector('.now-wrap .now');
const nowH = Math.round(nowCard ? nowCard.offsetHeight : 0);
if(nowH > 20) document.documentElement.style.setProperty('--nowh', nowH + 'px');
/* 歌单页的把头也钉住：给它俩让出的总高度按当前 CSS 实时算（卡高 + 卡下边距 + 按钮高 + 按钮下边距），
顺带把缓存刷新掉，滚动时就不用再量 */
pinGeom(true);
measurePaneDocTop();
/* 整块的文档位置会随上面那些块变高变矮而移动，缓存跟着作废并当场重量一次 */
pinRecal();
}
/* 面板在文档里离顶多远。滚动时用它换算出「面板顶还剩多少」，
省掉每帧去读一次 rect（读一次就要重排一次，这一段卡就卡在这儿） */
var paneDocTop = 0;
function measurePaneDocTop(){
const p = paneRef || (paneRef = document.getElementById('pane'));
if(!p) return;
paneDocTop = Math.round(p.getBoundingClientRect().top + (window.scrollY || 0));
}
function tuck(on){
if(on === tucked) return;
const sy = scTop();
const h0 = document.documentElement.scrollHeight;
tucked = on;
document.body.classList.toggle('head-tucked', on);
const d = document.documentElement.scrollHeight - h0;
/* 已经在顶部附近时别再补：否则展开会把人往下推，回不到页头 */
const ny = (d > 0 && sy < d + 40) ? sy : Math.max(0, sy + d);
if(ny !== sy) scTo(ny);
lastY = ny;                 /* 补偿是程序造成的位移，不算用户往下滚 */
if(on) tuckAt = ny;
}
const headEl = document.querySelector('.list-head');
let pinPad = 0, paneRef = null, capEl = null, capPin = null;
function pinGeom(force){
/* 滚动热路径每帧都会问一次，没让 force 就直接给上次量好的数：
量高度要强制布局，跟着手指每帧量会把合成器拖慢，表现出来就是「跟手时一顿一顿」 */
if(!force && nvCache > 0) return nvCache;
const nw = document.querySelector('.now-wrap'), rb = document.getElementById('randomBtn');
if(!nw || !rb) return nvCache > 0 ? nvCache : 174;
const card = nw.querySelector('.now') || nw;
const nh = Math.round(card.offsetHeight);
if(nh > 20 && nh !== nhCache){
nhCache = nh;
document.documentElement.style.setProperty('--nowh', nh + 'px');
}
/* 整块（心动卡 + 随机曲目 + 固定栏）的实际高度：白线 y、列表让位、滑轨顶端都用它 */
const pe = pinRef || (pinRef = document.getElementById('pin'));
if(pe){
/* v91：吸住时 .pin 自己带了 padding-top:--tbhp（把盒子顶到屏幕顶），
量高度得把这段 padding 减掉，否则 --pinh 会自己往上滚成雪球 */
const _stuckNow = document.body.classList.contains('pin-stuck') || pe.classList.contains('stuck');
const _pad = _stuckNow ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tbhp')) || 0) : 0;
const ph = Math.round(pe.offsetHeight - _pad);
if(ph > 40 && ph !== pinHCache){
pinHCache = ph;
document.documentElement.style.setProperty('--pinh', ph + 'px');
}
}
const nv = navFixPx(nw, rb);
if(nv !== nvCache){
nvCache = nv;
document.documentElement.style.setProperty('--navfix', nv + 'px');
}
return nv;
}
/* ---- 吸住判定：量得准、量歪了也能自己纠回来 -------------------------------
玻璃底（.pin-glass / .pin-strip）只在 body 挂上 pin-stuck 才 opacity:1。
这条判定靠「这块从文档哪个位置开始吸」这个数，而它只在第一次滚动时量一次。
真机上第一次量的时机常常早于版面定稿（字体还没换完、安全区/视口高还在跳、
--tbhp / --pinh 刚写进去），量歪了判定就永远不成立：块靠 sticky 自己黏在顶上，
看着像吸住了，玻璃却一辈子不亮 —— 表现就是固定区没底、列表字从背后穿上来叠字。
所以：滚动停手、尺寸变化、字体就绪之后都重量一次，并且以「眼睛看到的」兜底。 */
function pinTbNow(){
return Math.round(tbhpPx());
}
/* 量的是前面的占位 .pin-slot（在流里、位置恒定），再加回心动卡自己的上边距。
不能用 .pin 的 rect：吸住时它是 fixed，rect.top 永远等于 --tbhp，量出来会把判定写死 */
function pinMeasureDocTop(pe, tbNow){
const _slot = document.getElementById('pinSlot');
const _mt = Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pinmt')) || 0);
if(_slot){
const v = Math.round(_slot.getBoundingClientRect().top + (window.scrollY || 0) + _mt);
if(isFinite(v) && v >= 0) return v;
}
const _r = pe.getBoundingClientRect();
return Math.round(_r.top > tbNow + 0.5 ? _r.top + (window.scrollY || 0) : (window.scrollY || 0));
}
function pinApply(st){
const pe = pinRef || (pinRef = document.getElementById('pin'));
if(!pe) return;
const chg = (st !== pinStuck);
pinStuck = st;
pe.classList.toggle('stuck', st);
document.body.classList.toggle('pin-stuck', st);
/* v93：吸住/脱离这一下是「结构换位」（sticky ↔ fixed、盒子顶到 0 再靠 padding 压回来），
必须一步到位。过渡一旦参与，整片固定区会先往下掉半个 --tbhp 再滑回来 ——
手指一过吸附线就看见心动卡整体往下抽一下（v91 引入的抖动）。 */
if(chg) pinNoSlide(pe);
}
function pinNoSlide(pe){
pe.style.transition = 'none';
void pe.offsetHeight;   /* 强制结算一次，让新落点在没有过渡的情况下生效 */
requestAnimationFrame(function(){ requestAnimationFrame(function(){ pe.style.transition = ''; }); });
}
function pinRecal(){
const pe = pinRef || (pinRef = document.getElementById('pin'));
if(!pe) return;
const tbNow = pinTbNow();
pinTbPx = tbNow;
pinMtPx = Math.round(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pinmt')) || 64);
pinDocTop = pinMeasureDocTop(pe, tbNow);
pinIOStart(tbNow);
pinGeomCheck();
/* 哨兵已经接管判定之后，就以哨兵为准：它看的是几何，不受「量出来的位置」影响 */
if(pinIOReady){
if(pinStuck){
if(!document.body.classList.contains('pin-stuck')) pinApply(true);
else if(!pe.classList.contains('stuck')) pe.classList.add('stuck');
}
return;
}
/* 哨兵还没回话（老浏览器 / 刚挂上）：先用滚动位置顶上 */
const sy = window.scrollY || 0;
if(pinDocTop - tbNow > sy + 2 && pe.getBoundingClientRect().top <= tbNow + 0.5){
pinDocTop = Math.round(sy + tbNow);
}
const st = sy >= pinDocTop - tbNow - 0.5;
if(st !== pinStuck) pinApply(st);
else if(st){ /* 状态没变但玻璃该在：确认一下类真在 body 上（真机偶发丢类） */
if(!document.body.classList.contains('pin-stuck')) pinApply(true);
else if(!pe.classList.contains('stuck')) pe.classList.add('stuck');
}
}
/* ---- 每帧几何判定（主）--------------------------------------------------
IntersectionObserver 在急速甩动时是延迟投递的：手指一甩，回调要等到浏览器
有空才来，玻璃就会慢半拍、甚至整段路都不出。所以主判定改成每帧同步读一次
哨兵的 rect —— In 哨兵的底边就是 .pin 在文档流里的上沿，它越过 --tbhp 就是贴住了。
只读一个 1px 元素的位置、不动任何样式，热路径上代价极小；6px 死区防抖。
IO 仍然留着：程序性滚动（锁着 update）时由它兜底。 */
function pinGeomCheck(){
const el = pinSentInEl || (pinSentInEl = document.getElementById('pinSentIn'));
if(!el) return;
const bottom = el.getBoundingClientRect().bottom;
if(!pinStuck){
if(bottom <= pinTbPx + 1) pinApply(true);
}else if(bottom > pinTbPx + 7){
pinApply(false);
}
}
/* ---- 吸附哨兵（IntersectionObserver）------------------------------------
不看 scrollY、不看量出来的文档位置：占位块 .pin-slot 的上沿就是 .pin 在文档流里
的位置，两枚 1px 哨兵贴在它上沿（In 的底边正好压在上沿，Out 再往上 8px）。
视口根的上边被 rootMargin 下压 --tbhp，于是：
In 出视野  → 这块已经贴到顶了，垫玻璃；
Out 回视野 → 真的离开了，撤玻璃；
两者之间 8px 死区，停在边界上也不会来回闪。
管理栏拉开时 --tbhp 变了，rootMargin 跟着重建。 */
var pinObs = null, pinObsTb = -1, pinIOReady = false, pinInInt = null, pinOutInt = null;
/* ---- 真机排障角标：网址加 &dbg=1 才出现，平时完全不参与 ----------------
左侧一行小字，直接读出「类有没有挂上」「玻璃层算不算可见」「层数和几何」。
真机复测还漏的时候，一张截图就能分清是判定没跑、还是图层没绘制。 */
(function(){
if(!/[?&]dbg=1/.test(location.search)) return;
var d = document.createElement('div');
d.style.cssText = 'position:fixed;left:6px;bottom:150px;z-index:9999;max-width:96vw;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.72);color:#7ef0c0;font:11px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;pointer-events:none';
function up(){
var g = document.querySelector('.pin-glass'), b = document.querySelector('.pin-blur'), pe = document.getElementById('pin');
var cs = g ? getComputedStyle(g) : null;
var cb = b ? getComputedStyle(b) : null;
var r = pe ? pe.getBoundingClientRect() : {top:-1};
d.textContent =
'ver55  stuck=' + document.body.classList.contains('pin-stuck') +
'  io=' + pinIOReady + '  docTop=' + pinDocTop + '\n' +
'glass vis=' + (cs ? cs.visibility : '?') + ' bg=' + (cs ? cs.backgroundColor : '?') + '\n' +
'blur vis=' + (cb ? cb.visibility : '?') + ' bf=' + (cb ? (cb.backdropFilter || cb.webkitBackdropFilter || '-') : '?') + '\n' +
'pin.top=' + Math.round(r.top) + '  tb=' + pinTbPx + '  y=' + Math.round(window.scrollY || 0);
requestAnimationFrame(up);
}
document.documentElement.appendChild(d);
up();
})();
function pinIOStart(tbNow){
if(!('IntersectionObserver' in window)) return;
const slot = document.getElementById('pinSlot');
const a = document.getElementById('pinSentIn'), b = document.getElementById('pinSentOut');
if(!slot || !a || !b) return;
if(pinObs && pinObsTb === tbNow) return;
if(pinObs) pinObs.disconnect();
pinObsTb = tbNow;
pinObs = new IntersectionObserver(function(ents){
for(let i = 0; i < ents.length; i++){
const en = ents[i];
if(en.target.id === 'pinSentIn') pinInInt = en.isIntersecting;
else pinOutInt = en.isIntersecting;
}
if(pinInInt === null) return;
pinIOReady = true;
if(!pinStuck && pinInInt === false) pinApply(true);
else if(pinStuck && pinOutInt === true) pinApply(false);
}, {root: null, rootMargin: '-' + tbNow + 'px 0px 0px 0px', threshold: 0});
pinObs.observe(a);
pinObs.observe(b);
}
function update(){
raf = 0;
if(!capEl){
capEl = document.querySelector('.pin-cap');
capPin = document.getElementById('pin');
}
if(window.__dadaLock){ lastY = scTop(); return; }
if(document.body.classList.contains('filters-stuck')) document.body.classList.remove('filters-stuck');
/* 曲风栏已经回到页面里不吸顶，上面那两条也就没有收起的理由，始终保持原样 */
tuck(false);
const paneEl = paneRef || (paneRef = document.getElementById('pane'));
if(!paneEl) return;
/* 整块吸附后不再需要逐帧顶替（原 pinpad 那套）：pin 自己贴在 0，面板用固定的
--pinh 让位，两边都是常数，滚动里一次 DOM 都不用读 */
if(document.body.classList.contains('artist-open')) pinGeom(true);
/* 固定区下沿那条渐隐暗部（CSS 见 .pinfade），body 直属，不跟着列表滚 */
(function(){
if(document.getElementById('pinFade')) return;
var d = document.createElement('div');
d.className = 'pinfade'; d.id = 'pinFade'; d.setAttribute('aria-hidden','true');
document.body.appendChild(d);
})();
/* 玻璃底只在这块真的吸住之后才铺出来：每帧按哨兵的几何位置判，
急速甩动也跟得上（老的「按滚动数值算」已经废弃，那个依赖量出来的位置） */
if(pinDocTop < 0){ pinRecal(); }
else pinGeomCheck();
/* v99：页头 / 「434 首」那块不再做淡出 —— 胶囊和头像组都跟随页面滚走，
它们本来就会整块滑出去，没什么要「淡掉免得露出半截」的了 */
/* v90：顶带盖子的开关直接按几何判：.pin 的上沿一旦贴到 --tbhp 就算吸住，
把 .pin-cap 打开。不依赖 pin-stuck 那个类，某个浏览器里状态没落到类上也不会漏 */
if(capEl){
var _tb = tbhpPx();
var _pt = capPin ? capPin.getBoundingClientRect().top : 9999;
var _on = _pt <= _tb + 1;
if(capEl.__on !== _on){ capEl.__on = _on; capEl.classList.toggle('on', _on); }
}
}
function onScroll(){
if(!raf) raf = requestAnimationFrame(update);
/* 滚动这一下把固定栏玻璃的模糊摘掉，停下 150ms 再装回去：
只有这个类在变，不碰其它样式，热路径上没有额外重排 */
const de = document.documentElement;
if(!de.classList.contains('is-scrolling')) de.classList.add('is-scrolling');
clearTimeout(_blurOffT);
_blurOffT = setTimeout(function(){
de.classList.remove('is-scrolling');
/* 停手这一刻版面肯定是定稿的：把吸附位置重新量一次，量歪了就在这儿纠回来 */
pinRecal();
}, 150);
}
var _blurOffT = 0;
window.addEventListener('scroll', onScroll, {passive:true});
(function(){
const box = document.getElementById('paneScroll');
if(box) box.addEventListener('scroll', onScroll, {passive:true});
})();
window.addEventListener('resize', function(){ isMobile = mqMobile.matches; syncOffsets(); onScroll(); });
/* 字体换完 / 从后台回来 / 转屏之后版面都会再动一次，吸附位置跟着重量 */
if(document.fonts && document.fonts.ready) document.fonts.ready.then(function(){ pinRecal(); });
window.addEventListener('pageshow', function(){ pinRecal(); });
window.addEventListener('orientationchange', function(){ setTimeout(pinRecal, 350); });
/* 外面的「点歌滚到心动栏」要先把这个上收展开，否则量到的位置是压缩后的 */
window.__dadaUntuck = function(){ tuck(false); };
window.__dadaSyncOffsets = syncOffsets;
/* 进出歌手页这类「一下子换了版面」的动作，要当场重判一次吸附收窄 */
window.__dadaPinUpdate = function(){ if(!raf) update(); };
/* 程序性定位期间锁住上收判定，别让补偿滚动把落点带偏 */
window.__dadaLockScroll = function(on){
window.__dadaLock = !!on;
if(!on){
lastY = scTop();
if(!raf) raf = requestAnimationFrame(update);
}
};
if(document.readyState !== 'loading'){ syncOffsets(); update(); }
else document.addEventListener('DOMContentLoaded', function(){ syncOffsets(); update(); });
})();
/* 歌手页那条切割线要和初始页落在同一处：心动卡 + 卡的下边距 + 随机曲目 + 它的下边距，
全部从当前 CSS 读。以后谁调这两个 margin，两边一起跟着走 */
function navFixPx(nw, rb){
const csN = getComputedStyle(nw), csR = getComputedStyle(rb);
return Math.round(
nw.offsetHeight +
(parseFloat(csN.marginBottom) || 0) +
rb.offsetHeight +
(parseFloat(csR.marginBottom) || 0)
);
}
/* 歌手页把心动卡 / 随机曲目 / 表头一起钉住：量一次高度写进 CSS 变量，pane 好让位 */
function setArtistFix(){
const nw = document.querySelector('.now-wrap'), rb = document.getElementById('randomBtn');
const root = document.documentElement;
if(!nw || !rb){ return; }
const mt = parseFloat(getComputedStyle(nw).marginTop) || 0;
const nowH = Math.round(nw.offsetHeight);
root.style.setProperty('--nowmt', Math.round(mt) + 'px');
/* --nowh 只记心动卡本身的高度，随机曲目自己按「10 + nowh + 14」排（和初始页那 14px 一致） */
root.style.setProperty('--nowh', nowH + 'px');
root.style.setProperty('--navfix', navFixPx(nw, rb) + 'px');
/* 这里原来挂了一个 scroll 监听：只要页身被动就每帧拉回 __dadaPinY。
那等于把歌手页的页身钉死（滚动无效）。现在两边滚动口径一致，取消这段回拉，
页身交给 .pin / .pane 各自的 sticky 处理 */
}
function clearArtistFix(){
const st = document.documentElement.style;
st.removeProperty('--nowmt'); st.removeProperty('--nowh'); st.removeProperty('--navfix');
}
/* 心动卡一换歌高度就会变（空卡两行、有歌三行）。盯住它的尺寸，
变的那一帧就把歌手页那两块的位置补算回来，间距始终是 14px */
(function(){
if(typeof ResizeObserver !== 'function') return;
const nw = document.querySelector('.now-wrap');
if(!nw) return;
let tick = 0;
new ResizeObserver(function(){
if(tick) return;
tick = requestAnimationFrame(function(){
tick = 0;
/* 歌手页：钉住那几块要按新高度收回间距；歌单页：卡片高了一截，吸附落点也得跟着挪。
滚动路径改用缓存了，这里得先把缓存重量一遍再算 */
if(document.body.classList.contains('artist-open')) syncNowHeight();
else {
if(window.__dadaSyncOffsets) window.__dadaSyncOffsets();
if(window.__dadaPinUpdate) window.__dadaPinUpdate();
}
});
}).observe(nw);
})();
/* 心动卡里一有歌，卡片会长一点（多出歌手·专辑那行）。歌手页的两块是钉住的，
高度得当场补算，否则「随机曲目」会贴着卡片底边，间距从 14px 缩到 1px */
function syncNowHeight(){
if(!document.body.classList.contains('artist-open')) return;
const nw = document.querySelector('.now-wrap'), rb = document.getElementById('randomBtn');
if(!nw || !rb) return;
const root = document.documentElement;
const nowH = Math.round(nw.offsetHeight);
root.style.setProperty('--nowh', nowH + 'px');
root.style.setProperty('--navfix', navFixPx(nw, rb) + 'px');
if(window.__dadaBarSync) window.__dadaBarSync();
}
/* 「随机曲目」这行字：进歌手页时一道白色柔光从左扫到右，
文案一律就是「随机曲目」，不再把歌手名顶进去（名字太长会挤掉字、也会把按钮撑歪） */
function randSwitchLabel(name){
const b = document.getElementById('randomBtn');
if(!b) return;
const t = b.querySelector('.rb-txt');
if(!t) return;
const next = '随机曲目';
const same = t.textContent === next;
/* 不管换不换字，这道光都要扫：它是「进/出歌手页」的视觉交代 */
b.classList.remove('sweeping');
void b.offsetWidth;
b.classList.add('sweeping');
clearTimeout(b._swOffT);
b._swOffT = setTimeout(function(){ b.classList.remove('sweeping'); }, 1020);
clearTimeout(b._lblT);
clearTimeout(b._lblT2);
if(same){ t.textContent = next; return; }
b._lblT = setTimeout(function(){
t.style.opacity = '0';
t.style.transform = 'translateY(2px)';
b._lblT2 = setTimeout(function(){
t.textContent = next;
t.style.opacity = '1';
t.style.transform = 'none';
}, 140);
}, 360);
}
function openArtist(name, album, focusSong, restore){
if(!name) return;
if(!TRACKS.some(r => splitArtists(r.a).indexOf(name) >= 0)) return;
/* 只有从列表进来才记返回位置；在歌手页里换歌手不该覆盖它 */
const fromList = !document.body.classList.contains('artist-open');
if(fromList){
artistReturnY = scTop();
avStack.length = 0;
artistTagDirty = false;
/* 歌手页不带情绪栏：一进页就把情绪行淡出、换回曲风 / 歌手两行，退回列表再按模式还原 */
swapFilters(function(){
const filA = document.querySelector('.filters');
if(filA) filA.classList.remove('mood-on');
});
/* 记住列表里歌手栏滑到哪儿了：退出时滑回原处，别让人重新找 */
const acFrom = document.getElementById('artistChips');
artistListScroll = acFrom ? acFrom.scrollLeft : 0;
}
/* 页内换歌手：把上一位压进「‹」的栈，逐级回退用 */
else if(!restore && avState.name && avState.name !== name){
avStack.push({ name: avState.name, mode: avState.mode, tag: avState.tag, y: scTop() });
if(avStack.length > 20) avStack.shift();
}
avState.name = name;
/* 换了歌手 / 重新进页：上一轮抽中留下的打乱顺序作废，回到按热度 */
avState.shuff = null;
avState.lastShuff = null;
const avListEl = document.getElementById('avList');
if(avListEl) avListEl.classList.remove('no-anim');
/* 曲风前提：页内换歌手就沿用页里已选的曲风，从列表进来则跟着列表当下的筛选 */
if(fromList){
avState.tag = (state.tag && state.tag !== '全部') ? state.tag : '全部';
} else if(restore && restore.tag){
avState.tag = restore.tag;
}
/* 这位歌手名下没有这个曲风的歌，就不拿它当前提：免得一进歌手页就是空页，
那颗曲风本来也已经灰掉点不动了 */
if(avState.tag && avState.tag !== '全部' &&
!TRACKS.some(r => splitArtists(r.a).indexOf(name) >= 0 && r.g === avState.tag)){
avState.tag = '全部';
}
/* 点歌手名进来默认按热度；点专辑名进来则定位到该专辑；回退时还原离开时的模式 */
avState.mode = restore ? (restore.mode || 'hot') : (album ? 'album' : 'hot');
/* 从列表点专辑名进来，记住点的是哪一首，进页后把它点亮并滚到它 */
avState.focus = (typeof focusSong === 'number' && focusSong >= 0) ? focusSong : null;
/* 这首歌不属于当前歌手（比如在歌手页里又点了别人），就不保留高亮 */
if(avState.focus != null && (!TRACKS[avState.focus] || splitArtists(TRACKS[avState.focus].a).indexOf(name) < 0)) avState.focus = null;
/* 那道白色柔光：扫过时把「随机曲目」换成这位歌手的名字 */
randSwitchLabel(name);
const avEl = $('#artistView');
avCloseToken++;
avEl.hidden = false;
/* 表头并进整块吸附：和曲风栏、歌手栏一起装进 .pin，
白线（av-head 底边那条）自然落在整块底缘，和歌单页同一个位置 */
const avHeadEl = document.querySelector('.av-head');
const pinEl = document.getElementById('pin');
if(avHeadEl && pinEl && avHeadEl.parentElement !== pinEl){
pinEl.appendChild(avHeadEl);
}
document.body.classList.add('artist-open');
NOW_Y = null; NOW_KEY = '';
/* 从列表进来：固定栏从下方升上来落位。页内换歌手不再滑，免得每次换人都弹一下 */
if(fromList){
document.body.classList.add('is-entering');
clearTimeout(enterT);
enterT = setTimeout(function(){ document.body.classList.remove('is-entering'); }, 620);
}
setArtistFix();
/* 曲风栏：数字换成这位歌手的分布，没有的曲风灰掉 */
renderTagChips();
/* 歌手栏：当前这位顶到第一位，标签格换成名字，滑块回行首 */
setArtistRow(name);
avEl.classList.remove('is-open');
requestAnimationFrame(() => requestAnimationFrame(() => avEl.classList.add('is-open')));
const head = document.querySelector('.list-head'), lb = $('#list'), abr = $('#alphaBar');
if(head) head.style.display = 'none';
if(lb) lb.style.display = 'none';
if(abr) abr.style.display = 'none';
renderArtist(album || '', {noScroll: true});
/* 跳转后的落点由这里统一决定：先展开、锁住上收判定，再即时定位并校正一次 */
if(window.__dadaLockScroll) window.__dadaLockScroll(true);
if(window.__dadaUntuck) window.__dadaUntuck();
const place = function(){
const pane = document.getElementById('pane');
if(!pane) return;
const _cs = getComputedStyle(document.documentElement);
const _pinh = Math.round(parseFloat(_cs.getPropertyValue('--pinh')) || 0);
const _tb = Math.round(tbhpPx());
const pinEl3 = document.getElementById('pin');
/* 三个页面都是整页滚动：唯一的目标就是让整块吸在视口顶（让出 --tbhp），
歌手页 / 专辑页的列表紧接着块的下沿开始。
「‹」回退时直接回到离开那一刻的页面滚动位置（restore.y 现在就是 scrollY）；
从列表点专辑 / 歌手进来，则滚到那一行刚好露在块下面 */
let target = Math.max(0, pinStickyY());
if(restore && typeof restore.y === 'number'){
target = Math.max(0, restore.y);
} else {
const pickRow = (avState.focus != null && document.querySelector('#avList .row[data-i="' + avState.focus + '"]')) || null;
let anchor = null;
if(pickRow){
anchor = absTop(pickRow) - _pinh - _tb - 36;
} else if(album){
const t = Array.from(document.querySelectorAll('#avList .alb-card[data-alb]'))
.find(g => g.getAttribute('data-alb') === album);
if(t) anchor = absTop(t) - _pinh - _tb;
}
if(anchor != null && anchor > target) target = anchor;
}
window.scrollTo(0, target);
/* 页身不再锁：歌手页与歌单页共用同一套页身滚动（.pin 自己吸顶），
页身锁死那套只在需要时由外部临时调用 __dadaLockScroll */
window.__dadaPinY = Math.round(window.scrollY);
/* 数组一变（曲风行收起、歌手行留着），固定栏高度跟着变，滑轨要重新量一次 */
if(window.__dadaBarSync) window.__dadaBarSync();
/* 落位之后心动卡已经在顶端，收窄和位置当场对齐，不留一次跳 */
if(window.__dadaPinUpdate) window.__dadaPinUpdate();
};
requestAnimationFrame(() => requestAnimationFrame(place));
setTimeout(function(){
place();
if(window.__dadaLockScroll) window.__dadaLockScroll(false);
}, 340);
if(typeof navRecord === 'function') navRecord();
}
function closeArtist(){
const av = $('#artistView');
if(!av || av.hidden) return;
randSwitchLabel(null);   /* 退回列表：同样是这道光扫过去，字换回「随机曲目」 */
avStack.length = 0;   /* 退回列表 = 这条歌手页的分支走完了 */
/* 先淡出，落回列表时再淡入，切换不硬切 */
av.classList.remove('is-open');
/* 退回列表：按当前模式把栏换好（也在淡出这段时间里完成，列表淡入时已经是情绪栏） */
swapFilters(function(){
const filB = document.querySelector('.filters');
if(filB) filB.classList.toggle('mood-on', state.mode === 'mood');
});
const token = ++avCloseToken;
setTimeout(function(){
if(token !== avCloseToken || av.classList.contains('is-open')) return;
av.hidden = true;
/* 表头放回歌手页里，下次进来还在原位 */
const avHeadBack = document.querySelector('.av-head');
if(avHeadBack && avHeadBack.parentElement !== av){
av.insertBefore(avHeadBack, av.firstChild);
}
document.body.classList.remove('artist-open');
document.body.classList.remove('is-entering');
NOW_Y = null; NOW_KEY = '';
clearArtistFix();
document.body.style.paddingBottom = '';
document.documentElement.style.overflow = '';
window.__dadaPinY = null;
if(window.__dadaSyncOffsets) window.__dadaSyncOffsets();
if(window.__dadaBarSync) window.__dadaBarSync();
/* 回列表后心动卡可能已经在顶端，也要重判一次收窄 */
if(window.__dadaPinUpdate) window.__dadaPinUpdate();
/* 曲风栏重画：数字从「这位歌手的分布」还原成全局分布，高亮交还给列表的筛选 */
renderTagChips();
/* 歌手栏：清掉「谁排第一」，标签还回「歌手」，滑块回到列表原来的位置 */
setArtistRow('');
const tagMoved = artistTagDirty;
if(tagMoved){
/* 歌手页里改过曲风：列表按它重抽一批，回到列表看到的就是同一范围 */
artistTagDirty = false;
shuffleBatch();
renderList();
}
const head = document.querySelector('.list-head'), lb = $('#list'), abr = $('#alphaBar');
[head, lb, abr].forEach(function(el){
if(!el) return;
el.style.display = '';
el.classList.remove('fade-in');
void el.offsetWidth;
el.classList.add('fade-in');
});
const psClear = document.getElementById('paneScroll');
if(psClear) psClear.classList.remove('no-scroll');
const avClear = document.getElementById('artistView');
if(avClear) avClear.classList.remove('short');
/* 曲风变了列表内容也换了，回原位会落在不相干的地方：这时从列表头看起
（不是滚到页面 0——那样页头会重新露出来；滚到固定区刚好吸住的位置，
视觉上就是「列表第一首顶在块下面」，和内部滚动时代一致）
注意：歌手页一藏起来，文档会瞬间变矮、滚动被浏览器夹到 0，
所以落点不能在同一个任务里设，要等版面（和夹位）落定之后再补两次 */
const backY = tagMoved ? pinStickyY() : Math.max(0, artistReturnY);
const landBack = function(){
if(Math.abs((window.pageYOffset || 0) - backY) > 1) window.scrollTo(0, backY);
if(window.__dadaPinUpdate) window.__dadaPinUpdate();
};
requestAnimationFrame(function(){ landBack(); requestAnimationFrame(landBack); });
setTimeout(landBack, 120);
if(typeof navRecord === 'function') navRecord();
}, 200);
}
let avCloseToken = 0;
/* 进歌手页那一下「固定栏升起」的定时器：只留最后一次，免得连点几个歌手叠着动 */
let enterT = 0;
/* 字母条是不是亮着（「按字母」点亮的状态）：排字母分组、显示条子都以它为准 */
function alphaBarOn(){
const b = document.getElementById('alphaBar');
return !!(b && b.classList.contains('on'));
}
function renderList(){
const filtered = isFiltered();
const searching = !!state.query;
/* 每次重渲染都撤掉上一次「把抽中行顶到首位」临时垫的那截底部高度，
不然切回随机 20 首那档，列表底下还挂着几百像素空白 */
const listEl0 = document.getElementById('list');
if(listEl0) listEl0.style.paddingBottom = '';
/* 点曲风 / 歌手只是把 pool 缩小，不再改变「全部 / 随机」这套视图；搜索则一律列全部匹配 */
const showAll = !!state.showAll || searching;
let list;
if(showAll){
/* 当前 pool 的全部：整个歌单，或选中的曲风 / 歌手 / 搜索词 */
list = pool().slice();
if(searching || state.hotSort){
/* 搜索 / 按热度：按网易云三榜热度排 */
list.sort(byHot);
} else {
/* 按歌名拼音 A-Z 分组，同组内再按专辑 */
list.sort((x, y) => {
const kx = songKey(x), ky = songKey(y);
if(kx !== ky) return kx < ky ? -1 : 1;
return byAlbum(x, y);
});
}
} else {
/* 搜索过程中批次可能被筛成空，回到随机推荐时自动补一批，免得列表空着 */
if(!state.batch.length) shuffleBatch();
list = state.batch.slice();
if(state.sortMode === 'len'){
list.sort((x, y) => x.t.length - y.t.length || x.t.localeCompare(y.t, 'zh'));
} else if(state.sortMode === 'artist'){
list.sort((x, y) => x.a.localeCompare(y.a, 'zh') || x.t.localeCompare(y.t, 'zh'));
}
}
/* 「全部 + 不是热度 + 不在搜索」就排字母分组、字母条里也备好字母：
分组头只看「是不是按热度」—— 按字母时始终显示，按热度时隐去；
字母条本身的展开 / 收起仍由它自己的 on 管（收起时只是不占高度，不影响分组） */
const grouped = showAll && !searching && !state.hotSort;
const titleEl = $('#listTitle');
if(titleEl){
if(filtered){
const parts = [];
if(state.mood !== '全部') parts.push(state.mood);
if(state.tag !== '全部') parts.push(state.tag);
if(state.artist !== '全部') parts.push(state.artist);
if(state.query) parts.push('“' + state.query + '”');
titleEl.textContent = parts.join(' · ') || '筛选结果';
} else if(showAll){
titleEl.textContent = state.hotSort ? '全部歌曲 · 按热度' : '全部歌曲';
} else {
titleEl.textContent = '随机推荐';
}
/* 这行标题始终不占位：筛选、搜索也不会让列表头多出一行，按钮位置永远不动 */
titleEl.classList.add('is-off');
}
/* 顶上的「‹」不再管曲风栏 / 歌手栏：筛选只由点同一颗 chip 取消，这里永远不出现 */
const backBtn = $('#backBtn');
if(backBtn) backBtn.hidden = true;
/* 筛选态整个第一行收起，不留空白 */
const headEl = document.querySelector('.list-head');
if(headEl) headEl.classList.toggle('is-filt', !!filtered);
const sInp = $('#search');
/* 提示文字恒定；筛选时也不会把搜索框自动撑开，点放大镜才展开 */
if(sInp) sInp.placeholder = '搜歌名、歌手、专辑（回车进歌手页）';
/* 「全部 / 随机」在拨片上：位置永远由这一行的 showAll 反写，别处不用再管 */
paintModeSwitch(showAll);
/* 随机：上面「按推荐」、下面「换一批」；全部：上面「按字母」、下面「按热度」；
两套都只在当前 pool（整个歌单或选中的曲风/歌手/搜索）里起作用 */
const allMode = showAll;
const sortBtn = $('#sortBtn'), shufBtn = $('#shuffleBtn');
if(sortBtn) sortBtn.style.display = allMode ? 'none' : '';
/* 「按推荐」和「按字数」两态亮同一套：这颗按钮在随机区里恒亮，不跟着排序方式开关 */
if(sortBtn) sortBtn.classList.add('on');
if(shufBtn) shufBtn.style.display = allMode ? 'none' : '';
const hotBtn = $('#hotBtn');
if(hotBtn){
hotBtn.style.display = allMode ? '' : 'none';
hotBtn.classList.toggle('on', showAll && !!state.hotSort);
}
const alphaBtn = $('#alphaBtn'), alphaBar = $('#alphaBar');
if(alphaBtn) alphaBtn.style.display = (allMode && !searching) ? '' : 'none';
if(alphaBar){
/* 两件事分开管：
① 列表里的字母分组头只看「是不是在按热度」（grouped，见上）；
② 字母条本身还是由自己的 on 决定露不露 —— 点「按字母」能收起、再点能展开 */
const barShow = !!grouped && alphaBar.classList.contains('on');
if(barShow){
const seenL = {};
list.forEach(r => { seenL[songLetter(r)] = 1; });
const letters = Object.keys(seenL).sort((a, b) => {
if(a === '#') return -1;
if(b === '#') return 1;
return a < b ? -1 : (a > b ? 1 : 0);
});
/* 重建字母表时把手点过的那个字母接着点亮：抽卡、重排都不该把它弄灭 */
const keepOn = alphaBar.querySelector('button.on');
const keepL = keepOn ? keepOn.getAttribute('data-l') : null;
alphaBar.innerHTML = letters.map(l => '<button data-l="' + l + '">' + l + '</button>').join('');
if(keepL){
const kb = alphaBar.querySelector('button[data-l="' + keepL + '"]');
if(kb) kb.classList.add('on');
}
} else {
alphaBar.classList.remove('on');
alphaBar.innerHTML = '';
}
if(alphaBtn) alphaBtn.classList.toggle('on', barShow);
/* 字母方案1：字母条展开时，右侧滑轨整条不出现、不可拖 */
const aOn = barShow;
if(aOn !== document.body.classList.contains('alpha-on')){
document.body.classList.toggle('alpha-on', aOn);
/* 字母条在整块里，展开会让整块变高：白线、面板让位、滑轨顶端都要跟着重量一次 */
if(window.__dadaSyncOffsets) window.__dadaSyncOffsets();
}
}
const box = $('#list');
if(!list.length){
/* 空状态：按「搜索没找到」和「筛条件太窄」说两句不一样的话 */
const q = String(state.query || '').trim();
const line = q
? '“' + esc(q.slice(0, 10)) + '”没找着，它大概躲起来听月亮了'
: '这个条件太苛刻，把歌全筛跑了';
box.innerHTML =
'<li class="grp ghost" aria-hidden="true">#</li>' +
'<li class="empty">' +
'<div class="empty-ico"><svg viewBox="0 0 24 24">' +
'<path d="M15.6 3.4a8.6 8.6 0 1 0 5 14.5A9.4 9.4 0 0 1 15.6 3.4z"/>' +
'<path d="M18.6 6.4h.01M21 9.6h.01"/>' +
'</svg></div>' +
'<p class="empty-t">' + line + '</p>' +
'<div class="empty-btns">' +
'<button class="pill" data-empty="clear">清除筛选</button>' +
'<button class="pill" data-empty="all">回到全部歌曲</button>' +
'</div>' +
'</li>';
$('#listCount').innerHTML = '<span class="lc-a">0 首</span><span class="lc-dot">·</span><span class="lc-b">共 ' + pool().length + ' 首</span>';
paintTagChips();
navRecord();
return;
}
const cardIn = batchIn;
batchIn = false;
const animate = cardIn || !listPainted;
box.classList.toggle('card-in', cardIn);
box.classList.toggle('no-anim', !animate);
/* 抽卡动效放完就撤掉，免得动画定格把 hover 的位移压住 */
if(cardIn){
clearTimeout(window.__cardInT);
window.__cardInT = setTimeout(function(){
box.classList.add('no-anim');
box.classList.remove('card-in');
}, (list.length - 1) * 26 + 480 + 80);
}
let lastGrp = '';
let listHTML = list.map((r, k) => {
const delay = animate ? (k * (cardIn ? 26 : 24)) : 0;
let head = '';
if(grouped){
const g = songLetter(r);
if(g !== lastGrp){ lastGrp = g; head = '<li class="grp">' + g + '</li>'; }
}
return head + rowHTML(r, delay, null, k + 1);
}).join('');
/* 不管切到哪份歌单，顶端都给 # 留出等高的一格：没有 # 开头的歌时那格是隐形的，位置不塌 */
if(!(grouped && songLetter(list[0]) === '#')){
listHTML = '<li class="grp ghost" aria-hidden="true">#</li>' + listHTML;
}
box.innerHTML = listHTML;
/* 本批就是全池时没必要写两遍（如「434 首 · 共 434 首」），只留总数 */
var poolTotal = pool().length;
$('#listCount').innerHTML = (list.length === poolTotal)
? '<span class="lc-b">共 ' + poolTotal + ' 首</span>'
: '<span class="lc-a">' + list.length + ' 首</span><span class="lc-dot">·</span><span class="lc-b">共 ' + poolTotal + ' 首</span>';
listPainted = true;
paintTagChips();
navRecord();
}
function esc(s){
return String(s == null ? '' : s)
.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/* ===== 抽歌与高亮 ===== */
/* 封面预热表：抽卡/换歌先把图拉进内存，挂上卡片时就能立刻画出来。
以前是同一张 <img> 反复换 src，图没下完时卡片上停着上一首的封面，
看起来就是「歌名换了、封面还是上一首」。 */
const _cvPre = Object.create(null);
function preloadCover(pic, size){
const u = coverURL(pic, size || 160);
if(!u || _cvPre[u]) return;
const im = new Image();
im.decoding = 'async';
im.src = u;
_cvPre[u] = im;                              /* 留住引用，别被回收 */
}
/* 首屏之后把全部缩略图在后台低调取完。
单张只有 3.8KB，但这 3.8KB 要跟 GitHub 往返一趟（国内实测 300~1100ms），
没预热到的歌在心动条里就先露渐变底 + 首字，看着就是「封面加载慢」。
service worker 对同源静态资源是「先给缓存、后台更新」，所以这里预取一次，
之后每次打开都是零等待。省流量 / 2G 下不预取，仍旧按需加载。 */
var _pfStarted = false;
function prefetchCovers(){
if(_pfStarted) return;
_pfStarted = true;
var c = navigator.connection || {};
if(c.saveData) return;
if(c.effectiveType && /(^|-)2g$/.test(c.effectiveType)) return;
var urls = [], seen = Object.create(null);
for(var i = 0; i < TRACKS.length; i++){
var u = TRACKS[i].pic ? coverURL(TRACKS[i].pic, 160) : '';
if(!u || seen[u]) continue;
seen[u] = 1;
urls.push(u);
}
var k = 0, live = 0;
function step(){
while(live < 6 && k < urls.length){
live++;
(function(u){
var im = new Image(), fin = false;
function done(){ if(fin) return; fin = true; live--; _cvPre[u] = im; setTimeout(step, 80); }
im.decoding = 'async';
im.onload = im.onerror = done;
/* 兜底：某一张卡住（弱网下偶发）不能把整条队列拖死，超时就跳过 */
setTimeout(done, 9000);
im.src = u;
})(urls[k++]);
}
}
step();
}
/* 首屏先让人看到东西，2 秒后（网络空下来）再开始后台预取 */
if(document.readyState === 'complete') setTimeout(prefetchCovers, 2000);
else window.addEventListener('load', function(){ setTimeout(prefetchCovers, 2000); });
/* 生成一张带三级回落的封面图：缩略图 → 本地原图 → 网易云 */
function nowCoverImg(pic, size){
const el = document.createElement('img');
el.className = 'cv';
el.alt = '';
el.decoding = 'async';
const thumb = coverURL(pic, size || 160);
const big = window.__DADA_LOCAL_COVERS ? coverURL(pic, 1200) : '';
const rem = coverRemote(pic, size || 160) || '';
if(big && big !== thumb) el.dataset.b = big;
if(rem && rem !== thumb) el.dataset.o = rem;
el.addEventListener('error', function(){
if(el.dataset.b && !el.dataset.fb){ el.dataset.fb = '1'; el.src = el.dataset.b; return; }
if(el.dataset.o && !el.dataset.fo){ el.dataset.fo = '1'; el.src = el.dataset.o; return; }
el.remove();
});
el.src = thumb;
return el;
}
function setNowCover(tr){
const cover = document.querySelector('.now-cover');
if(!cover) return;
cover.style.background = tr
? 'linear-gradient(150deg,' + tr.c1 + ',' + tr.c2 + ')'
: '';
cover.querySelector('.ch').textContent = tr ? tr.ch : '♪';
/* 旧封面当场摘掉：宁可先露渐变底 + 首字，也不让上一首的图停在新歌名下面 */
Array.prototype.slice.call(cover.querySelectorAll('img.cv')).forEach(function(n){ n.remove(); });
if(!tr || !tr.pic) return;
preloadCover(tr.pic, 160);
cover.appendChild(nowCoverImg(tr.pic, 160));
}
function setNow(){
const tr = state.idx >= 0 ? TRACKS[state.idx] : null;
/* 空卡时小标题统一写 Picked For You，两种模式一致，不再跟着模式改名 */
const kick = document.querySelector('.now .kicker');
if(kick) kick.textContent = '♪ Picked For You';
if(tr){
$('#nowTitle').textContent = tr.t;
$('#nowSub').textContent = tr.a + ' · ' + tr.al;
document.title = tr.t + ' · Dada';
} else {
/* 空卡的标题就是当前模式名：切到情绪模式时这儿也会跟着变 */
$('#nowTitle').textContent = state.mode === 'mood' ? '情绪模式' : '心动模式';
document.title = 'Dada · 歌单';
/* 零宽占位：空卡也占住「歌手 · 专辑」那一行，
卡片高度在抽中前后完全一致，下面的按钮/列表不会跟着跳 13px */
$('#nowSub').textContent = '\u200B';
}
setNowCover(tr);
/* 选中歌之后心动卡常亮呼吸，空着的时候不亮 */
const nc = document.querySelector('.now');
if(nc) nc.classList.toggle('is-picked', !!tr);
/* 卡片高度变了（空卡 → 有歌）就把歌手页那两块的位置重算一次 */
syncNowHeight();
/* 小标题行要不要换成播放条，跟着「有没有歌 / 有没有声」走 */
if(typeof npSync === 'function') npSync();
}
function setActiveRow(){
document.querySelectorAll('.row').forEach(el => {
el.classList.toggle('active', Number(el.dataset.i) === state.idx);
});
}
/* 抽中反馈：卡片选中框亮一下，右侧按钮收成对勾并扩一圈 */
function flashPick(){
const card = document.querySelector('.now');
if(card){
card.classList.add('is-picked');
card.classList.remove('is-flash');
void card.offsetWidth;
card.classList.add('is-flash');
setTimeout(() => card.classList.remove('is-flash'), 880);
}
const btn = document.getElementById('pickBtn');
if(btn){
btn.classList.remove('is-ok');
void btn.offsetWidth;
btn.classList.add('is-ok');
setTimeout(() => btn.classList.remove('is-ok'), 820);
}
}
/* 抽中定格：卡片往内收一下再回弹，作为“中了”的手感（尺度极小，不推列表） */
function tuckNow(){
const card = document.querySelector('.now');
if(!card) return;
card.classList.remove('is-tuck');
void card.offsetWidth;
card.classList.add('is-tuck');
setTimeout(function(){ card.classList.remove('is-tuck'); }, 640);
}
/* 老虎机滚动：抽中后让歌手自己的列表一路滚下来，把抽中那行停在列表首位。
先瞬移到目标上方约 9 行（用户看不到，因为紧接着就滚），保证每次都有一段“滚过一叠”的过程；
再用四阶缓出把尾巴拉长，越到后面越慢，最后对齐到像素级 */
function slotScrollToRow(row, ps, lead){
if(!row || !ps) return;
/* lead：停下时在行顶上方留出的余量。歌单页要给 2px —— 行间距正是 2px，
正好把上一行让出去、露出那条缝，选中框的 1px 描边和外发光就不会贴到列表裁剪边上被削掉 */
const pad = Math.max(0, lead || 0);
const rowTop = row.getBoundingClientRect().top - ps.getBoundingClientRect().top + ps.scrollTop;
const max = Math.max(0, ps.scrollHeight - ps.clientHeight);
const target = Math.min(max, Math.max(0, Math.round(rowTop - pad)));
const rowH = row.offsetHeight || 56;
const from = Math.min(target, Math.max(0, target - rowH * 9));
const dist = target - from;
const T = 1080;
ps.scrollTop = from;
if(dist < 2) return;
const t0 = performance.now();
(function step(t){
const k = Math.min(1, (t - t0) / T);
const e = 1 - Math.pow(1 - k, 4);
ps.scrollTop = from + dist * e;
if(k < 1) requestAnimationFrame(step);
else ps.scrollTop = target;
})(t0);
}
/* 洗牌位移（FLIP）：重排前记下每行在内容里的纵坐标，重排后从旧位置滑到新位置。
同时给列表挂 no-anim，关掉 .row 自带的 rise 入场，只留纯位移——
不然每次重排都整片淡入一次，看着像刷新，不像洗牌 */
var flipBatch = [], flipTimer = 0;
/* 把上一批洗牌留下的过渡位移清干净。抽中之后列表会重排好几次（洗牌、高亮、
曲风校正），只要有一批没走到收尾，行就会一直挂着一个 translateY ——
抽中那首于是停在离第一格一千多 px 的地方，和歌单页的落点对不上。 */
function flipReset(){
if(flipTimer){ clearTimeout(flipTimer); flipTimer = 0; }
flipBatch.forEach(function(el){
el.style.transition = '';
el.style.transform = '';
el.style.animation = '';
});
flipBatch = [];
}
function flipShuffle(prev){
const ul = document.getElementById('avList');
if(!ul) return;
ul.classList.add('no-anim');
flipReset();                     /* 可重入：新一批开始前先收掉上一批 */
const moved = [];
Array.prototype.forEach.call(ul.querySelectorAll('.row'), function(el){
const p = prev.get(el.dataset.i);
if(p == null) return;
const dy = p - el.offsetTop;
if(Math.abs(dy) < 1) return;
el.style.animation = 'none';
el.style.transition = 'none';
el.style.transform = 'translateY(' + dy + 'px)';
moved.push(el);
});
if(!moved.length) return;
flipBatch = moved.slice();
const batch = flipBatch;
requestAnimationFrame(function(){
requestAnimationFrame(function(){
batch.forEach(function(el, k){
/* 每行错开十几毫秒，叠出一叠纸牌被拨开的感觉 */
el.style.transition = 'transform .8s cubic-bezier(.2,.8,.2,1) ' + Math.min(140, k * 14) + 'ms';
el.style.transform = 'translateY(0)';
});
flipTimer = setTimeout(function(){
batch.forEach(function(el){
el.style.transition = '';
el.style.transform = '';
el.style.animation = '';
});
if(flipBatch === batch) flipBatch = [];
flipTimer = 0;
}, 1080);
});
});
}
/* 换一套行序：shuff 为 null 就是按热度。换完从旧位置滑过去，跟抽中那次同一套洗牌手感 */
function applyAvOrder(shuff){
const prev = new Map();
Array.prototype.forEach.call(document.querySelectorAll('#avList .row'), function(el){
prev.set(el.dataset.i, el.offsetTop);
});
avState.shuff = shuff;
renderArtist(null, { noScroll: true });
const ps = document.getElementById('paneScroll');
if(ps) ps.scrollTop = 0;
flipShuffle(prev);
}
/* 老虎机落格：抽中之后把歌手列表整张重排，抽中的那首钉在第一格，其余随机打散。
只在「按热度」视图里做（专辑视图是封面格，没有行的顺序可言） */
function slotShuffleList(i){
if(avState.mode === 'album') return false;
const order = slotShuffle(i);
avState.lastShuff = order;      /* 记一份：按热度点亮之后再点一下能回到这一套 */
applyAvOrder(order);
return true;
}
function pick(i, shake){
/* 重新抽歌一律停掉试听、清空进度（「换一批」不走这里，所以不会被打断）*/
if(typeof npStop === 'function') npStop(true);
state.idx = i;
setNow();
const avEl = document.getElementById('artistView');
let shuffled = false;
if(avEl && !avEl.hidden) shuffled = slotShuffleList(i);
setActiveRow();
if(avEl && !avEl.hidden){
if(shake) setTimeout(tuckNow, 260);
/* 歌手页 / 专辑页也滚到同一个落点：诗句整段露在玻璃下，和歌单页一致 */
scrollToNow(false);
/* 落地兜底：洗牌动画（1080ms）收尾之后整段重建一次列表。
FLIP 是靠 inline translateY 演的，中途被打断时那点位移会留在图层上，
光清 inline 也擦不掉（行会重叠、抽中那首落到离第一格一千多 px 的地方）。
重建节点最干净：行一定回到格子里，抽中那首回到第一格，和歌单页同一落点。
重建时列表仍挂着 no-anim，所以不会再淡入一次 */
if(shuffled) setTimeout(function(){
if(avEl.hidden) return;
flipReset();
renderArtist(null, { noScroll: true });
setActiveRow();
const p2 = document.getElementById('paneScroll');
if(p2) p2.scrollTop = 0;
/* 重建会把滚动位置带回 0，落点再对齐一次 */
scrollToNow(false);
}, 1180);
/* 专辑视图没有行的顺序：把抽中那首所在的专辑格挪到最前（歌单页是抽中那首在第一格），
不再让整页滚到专辑卡 —— 那样诗句必被推到玻璃后面 */
if(!shuffled) setTimeout(function(){
if(avEl.hidden || avState.mode !== 'album') return;
renderArtist(null, { noScroll: true });
setActiveRow();
const ul = document.getElementById('avList');
const al = (TRACKS[i] || {}).al || '';
const card = ul && ul.querySelector('.alb-card[data-alb="' + escA(al) + '"]');
if(card && ul.firstElementChild !== card) ul.insertBefore(card, ul.firstElementChild);
scrollToNow(false);
}, 1180);
} else {
/* 「全部」和随机 20 首一样，只把心动卡送到顶栏下的落点（卡顶 187）：
底部列表不做任何自动滚动、也不垫高 —— 抽中的那首可能落在视野之外，
但列表停在原地，不跟着整页一起往上涌 */
scrollToNow(shake);
}
flashPick();
}
/* 心动条拉上来之后的落点：同一屏尺寸只算一次，之后每点一次都停在同一处。
不这样做的话，卡片高度、小猫气泡这些实时量会让每次算出的 y 差几个像素，看起来就是“位置会挪”。 */
var NOW_Y = null, NOW_KEY = '', NOW_TOP = null;
function calcNowY(el){
const box = el.getBoundingClientRect();
const barEl = document.querySelector('.topbar');
/* 顶栏底 + 18px 小手带，再往下才是内容 */
const barBottom = 8 + (barEl ? barEl.offsetHeight : 42) + 18;
const y0 = box.top + window.pageYOffset;
/* 落点以诗句为准：三行诗整段停在玻璃下方 14px。
以前按「卡顶 = 顶栏底 + 56 + 63」推，392 宽下 y≈280，诗句第一行正好被推进玻璃后面，
点完只看得见卡片、看不见那句词。现在反过来算：先保诗句完整，卡片往下让 */
const quote = document.querySelector('.ghost-quote');
let y;
if(quote){
const qTop = quote.getBoundingClientRect().top + window.pageYOffset;
y = qTop - (barBottom + 14);
}else{
y = y0 - (barBottom + 56);
}
/* 不再用卡片的 rect 兜底：固定区吸住之后 rect 是被吸住的位置，
拿它算"卡片也要露出来"会算出错的落点（矮屏上直接把人送到 408）。
诗句停在玻璃下、卡片就在它下面 64px，屏再矮也是同屏可见 */
return Math.max(0, Math.round(y));
}
function scrollToNow(shake){
const el = document.querySelector('.now-wrap');
if(!el) return;
/* 曲风栏上收时心动栏是折叠的，先展开再量位置 */
if(window.__dadaUntuck) window.__dadaUntuck();
const key = window.innerWidth + 'x' + window.innerHeight;
/* 心动卡在文档里的绝对顶：布局没动就沿用上次的落点；
换屏尺寸、收起标题、进出歌手页这些让它换位置的改动，才重新算一次 */
const cardTop = el.getBoundingClientRect().top + window.pageYOffset;
if(NOW_Y == null || NOW_KEY !== key || NOW_TOP == null || Math.abs(cardTop - NOW_TOP) > 2){
NOW_Y = Math.round(calcNowY(el));
NOW_KEY = key;
NOW_TOP = cardTop;
}
const y = Math.max(0, NOW_Y);
window.__pickGuardUntil = Date.now() + 2600;
let stopped = false;
const bail = function(){ stopped = true; };
window.addEventListener('touchstart', bail, {passive:true, once:true});
window.addEventListener('wheel', bail, {passive:true, once:true});
window.scrollTo({top:y, behavior:'smooth'});
/* 平滑停下再对齐一像素不差；之后布局怎么变都不再追，位置就此钉住 */
let still = 0, last = Math.round(window.scrollY), t0 = Date.now();
(function watch(){
if(stopped || Date.now() - t0 > 2600) return;
const cur = Math.round(window.scrollY);
if(cur === last) still++; else { still = 0; last = cur; }
if(still >= 8){
if(Math.abs(window.scrollY - y) > 1) window.scrollTo({top:y, behavior:'auto'});
/* 收尾再钉一次：这一段时间里别的「回列表头」都被 __pickGuardUntil 挡住了，
万一还有谁推了一下，宁可再对齐一次也不要停在半路 */
setTimeout(function(){
if(stopped) return;
if(Math.abs(window.scrollY - y) > 1) window.scrollTo({top:y, behavior:'auto'});
}, 900);
/* 正好停在落点的那一帧收一下，动静叠在定格上才像“中了” */
if(shake && !stopped) tuckNow();
return;
}
requestAnimationFrame(watch);
})();
}
var lastDrawT = 0;
var frameGap = isSmallScreen() ? 1000 / 30 : 15;
function loop(now){
if(now - lastDrawT >= frameGap){
lastDrawT = now;
drawClouds(now);
}
requestAnimationFrame(loop);
}
/* ===== 事件 ===== */
/* 手指横滑曲风/歌手那一行时，抬手误触的 click 不算数：位移超过 10px 直接吞掉 */
(function(){
var st = null;
['tagChips', 'artistChips'].forEach(function(id){
var box = document.getElementById(id);
if(!box) return;
box.addEventListener('pointerdown', function(e){
st = { x: e.clientX, y: e.clientY };
}, { passive: true });
box.addEventListener('pointercancel', function(){ st = null; }, { passive: true });
});
document.addEventListener('click', function(e){
var s0 = st; st = null;
if(!s0 || !e.target || !e.target.closest) return;
if(!e.target.closest('#tagChips [data-tag], #artistChips [data-artist]')) return;
if(Math.abs(e.clientX - s0.x) > 10 || Math.abs(e.clientY - s0.y) > 10){
e.stopPropagation();
e.preventDefault();
}
}, true);
})();
$('#tagChips').addEventListener('click', e => {
const c = e.target.closest('[data-tag]');
if(!c) return;
const tag = c.dataset.tag;
/* 真机上同一颗 chip 偶尔会被派发两次 click，第二次正好把刚选上的取消掉，
结果就是「筛了 / 点了却不亮」。350ms 内的同一颗只认第一次。 */
const box0 = $('#tagChips'), nowTs = Date.now();
if(box0.__lastTag === tag && nowTs - (box0.__lastTs || 0) < 350) return;
box0.__lastTag = tag; box0.__lastTs = nowTs;
flashPill(c, 420);
/* 歌手页里点曲风：在这位歌手名下筛，同时把这颗曲风交给列表，
这样退回列表时看到的就是同一个范围（不会再「歌手页筛了、列表没动」） */
if(document.body.classList.contains('artist-open')){
avState.tag = avState.tag === tag ? '全部' : tag;
if(state.tag !== avState.tag){
state.tag = avState.tag;
artistTagDirty = true;
}
/* 只切高亮，不重建：歌手页里那 200 多颗歌手 chip 没必要为了换一颗曲风重排一遍 */
paintTagChips();
renderArtist('', {noScroll: true});
/* 换了曲风：歌手页的曲目从头看起。整页滚动之后「列表头」就是固定区吸住的位置，
不是页面 0（页面 0 会把页头重新露出来） */
window.scrollTo(0, pinStickyY());
if(window.__dadaPinUpdate) window.__dadaPinUpdate();
if(window.__dadaBarSync) window.__dadaBarSync();
const nc0 = $('#tagChips').querySelector('[data-tag="' + tag.replace(/"/g, '\\"') + '"]');
if(nc0) flashPill(nc0, 560);
return;
}
state.tag = state.tag === tag ? '全部' : tag;
/* 曲风与情绪互斥：点了曲风就把情绪退回「全部」 */
state.mood = '全部';
renderChips(); shuffleBatch(); renderList();
/* 重绘会把刚点的那颗换掉，在新元素上补一次微光，接上常亮呼吸 */
const nc = $('#tagChips').querySelector('[data-tag="' + tag.replace(/"/g, '\\"') + '"]');
if(nc) flashPill(nc, 560);
/* 就地筛选：不自动下拉，曲风栏和上面的心动卡都留在原处 */
});
/* 曲风栏：点已选中的曲风再点一次即可取消，标签保持「曲风」不变 */
/* 情绪栏：单选，再点同一颗取消；同一颗 350ms 内的重复派发只认第一次（和曲风栏一个处理） */
$('#moodChips').addEventListener('click', e => {
const c = e.target.closest('[data-mood]');
if(!c) return;
const box = $('#moodChips'), ts = Date.now(), k = c.dataset.mood;
if(box.__lastMood === k && ts - (box.__lastTs || 0) < 350) return;
box.__lastMood = k; box.__lastTs = ts;
flashPill(c, 420);
setMood(k);
});
$('#artistChips').addEventListener('click', e => {
const c = e.target.closest('[data-artist]');
if(!c) return;
/* 曲风栏里的歌手名点一下就直进歌手页，不再就地筛选 */
const full = c.dataset.artist;
flashPill(c, 420);
/* 已经在歌手页里又点了同一位歌手 = 回列表，点别的则换歌手 */
if(document.body.classList.contains('artist-open') && avState.name === full){
closeArtist();
return;
}
openArtist(full);
});
$('#search').addEventListener('input', e => {
state.query = e.target.value.trim();
shuffleBatch(); renderList();
});
/* 搜索框折叠：默认只是一个圆形图标，点它才展开；空着失焦或按 Esc 收回去 */
(function(){
const wrap = $('#searchWrap'), btn = $('#searchToggle'), input = $('#search');
if(!wrap || !btn || !input) return;
/* 搜索框展开会让固定区高出一行（搜索框/字母条那 32px），整块高度要重量一次 */
function syncPin(){ if(window.__dadaSyncOffsets) window.__dadaSyncOffsets(); }
function closeSearch(){ wrap.classList.remove('open'); syncPin(); }
window.__dadaSearchClose = closeSearch;
btn.addEventListener('click', function(e){
e.preventDefault();
if(wrap.classList.contains('open')){ input.focus(); return; }
wrap.classList.add('open');
input.focus();
syncPin();
});
input.addEventListener('blur', function(){
if(!input.value.trim()) closeSearch();
});
/* 手指点到别处也收回，不用非得等失焦 */
document.addEventListener('pointerdown', function(e){
if(!wrap.classList.contains('open')) return;
if(wrap.contains(e.target)) return;
if(!input.value.trim()) closeSearch();
});
input.addEventListener('keydown', function(e){
if(e.key !== 'Escape' && e.key !== 'Esc') return;
e.preventDefault();
input.value = '';
input.dispatchEvent(new Event('input', {bubbles:true}));
input.blur();
});
})();
/* 搜索栏回车：命中歌手就直接跳歌手页 */
function artistFromQuery(q){
const low = String(q || '').trim().toLowerCase();
if(!low) return '';
const all = [];
TRACKS.forEach(r => splitArtists(r.a).forEach(n => { if(all.indexOf(n) < 0) all.push(n); }));
let hit = all.filter(n => n.toLowerCase() === low)[0];
if(!hit){
const part = all.filter(n => n.toLowerCase().indexOf(low) >= 0);
if(part.length === 1) hit = part[0];
}
return hit || '';
}
$('#search').addEventListener('keydown', e => {
if(e.key !== 'Enter') return;
const hit = artistFromQuery(e.target.value);
if(!hit) return;
e.preventDefault();
e.target.blur();
openArtist(hit);
});
function listClick(e){
/* 空状态里那两个出口按钮 */
const eb = e.target.closest('[data-empty]');
if(eb){
const act = eb.getAttribute('data-empty');
clearFilters();
if(act === 'all'){
resetView(true);
const bar = $('#alphaBar');
if(bar) bar.classList.add('on');
const ab = $('#alphaBtn');
if(ab) ab.classList.add('on');
} else {
/* 单纯清条件：回到随机推荐的正常一批，别让批次停在越界的位置 */
resetView(false);
}
renderList();
if(typeof pinHeadTop === 'function') pinHeadTop();
return;
}
const cv = e.target.closest('[data-albcv]');
if(cv){
e.stopPropagation();
openAlbSheet(cv.getAttribute('data-albcv'));
return;
}
/* 专辑行整条都能点：不止封面，点专辑名/年月/空白处也弹专辑信息 */
const ac = e.target.closest('#avList .alb-card[data-alb]');
if(ac){
e.stopPropagation();
openAlbSheet(ac.getAttribute('data-alb'));
return;
}
const lnk = e.target.closest('.lnk');
if(lnk){
e.stopPropagation();
const name = lnk.getAttribute('data-a') || lnk.getAttribute('data-owner');
const album = lnk.getAttribute('data-al') || '';
/* 点的是歌手 / 专辑名：记住所在那一行，进页后把这首点亮 */
const hostRow = lnk.closest('.row');
const fIdx = hostRow ? Number(hostRow.dataset.i) : null;
openArtist(name, album, fIdx);
return;
}
const tagBtn = e.target.closest('[data-tag-of]');
if(tagBtn){
e.stopPropagation();
if(!$('#artistView').hidden) closeArtist();
state.tag = tagBtn.dataset.tagOf;
/* 视图不动：在全部里就是这份全部，在随机里就抽这个曲风的 20 首 */
renderChips(); shuffleBatch(); renderList();
return;
}
const row = e.target.closest('.row');
if(!row) return;
pick(Number(row.dataset.i));
}
$('#list').addEventListener('click', listClick);
$('#avList').addEventListener('click', listClick);
/* ===== 视图导航：后退 / 前进（自带一条小历史栈，不去动浏览器历史） ===== */
var navHist = [], navPos = -1, navLock = false;
function navSnap(){
var avEl = document.getElementById('artistView');
var avOn = !!(avEl && !avEl.hidden);
return JSON.stringify({
t: state.tag, a: state.artist, q: state.query || '',
all: !!state.showAll, s: state.sortMode || 'default', h: !!state.hotSort,
av: avOn ? (avState.name || '') : '',
avm: avOn ? (avState.mode || 'hot') : ''
});
}
function navSync(){
var canBack = navPos > 0;
var b = document.getElementById('backBtn');
if(b) b.disabled = !canBack;
}
function navRecord(){
if(navLock || !navHist) return;
var k = navSnap();
if(navPos >= 0 && navHist[navPos] === k){ navSync(); return; }
navHist = navHist.slice(0, navPos + 1);
navHist.push(k);
if(navHist.length > 80) navHist.shift();
navPos = navHist.length - 1;
navSync();
}
function navApply(k){
var s;
try { s = JSON.parse(k); } catch(e){ return; }
navLock = true;
try{
state.tag = s.t; state.artist = s.a; state.query = s.q || '';
state.showAll = !!s.all; state.sortMode = s.s || 'default'; state.hotSort = !!s.h;
var sInp = document.getElementById('search');
if(sInp && sInp.value !== state.query) sInp.value = state.query;
renderChips();
shuffleBatch();
renderList();
var avEl = document.getElementById('artistView');
if(s.av){
if(!avEl || avEl.hidden || avState.name !== s.av){
openArtist(s.av, '', null);
} else if((avState.mode || 'hot') !== s.avm){
avState.mode = s.avm || 'hot';
renderArtist(null, {noScroll: true});
}
} else if(avEl && !avEl.hidden){
closeArtist();
}
} finally {
navLock = false;
navSync();
}
}
function navBack(){
var sheet = document.getElementById('albSheet');
if(sheet && sheet.classList.contains('show')){ closeAlbSheet(); return; }
if(navPos > 0){ navPos--; navApply(navHist[navPos]); return; }
var avEl = document.getElementById('artistView');
if(avEl && !avEl.hidden) closeArtist();
}
/* 歌手页的「‹」：页内换过歌手就先退回上一位（连滚动位置一起还原），
栈空了才退回跳进歌手页之前那一屏 */
$('#avBack').addEventListener('click', function(){
const sheet = document.getElementById('albSheet');
if(sheet && sheet.classList.contains('show')){ closeAlbSheet(); return; }
if(avStack.length){
const prev = avStack.pop();
flashPill(this, 420);
openArtist(prev.name, '', null, prev);
return;
}
closeArtist();
});
/* ===== 专辑弹层：点专辑组头封面，弹出这张专辑里的歌 ===== */
function openAlbSheet(al){
const mine = artistTracks().filter(r => r.al === al);
if(!mine.length) return;
const pic = (mine.find(r => r.pic) || {}).pic || '';
const r0 = mine[0];
$('#albBig').innerHTML = '<span style="position:absolute;inset:0;background:linear-gradient(145deg,' + r0.c1 + ',' + r0.c2 + ')"></span>' +
(pic ? coverImgTag(pic, 200) : '');
$('#albTitle').textContent = al;
const ts = (typeof ALBUM_TIME === 'object' && ALBUM_TIME[al]) ? new Date(ALBUM_TIME[al]) : null;
const yr = ts ? (ts.getFullYear() + '.' + String(ts.getMonth() + 1).padStart(2, '0')) : '发行时间未收录';
$('#albSub').textContent = [avState.name, yr, mine.length + ' 首'].filter(Boolean).join(' · ');
$('#albUl').innerHTML = mine.map(r => {
const i = TRACKS.indexOf(r);
return '<li class="alb-row' + (i === state.idx ? ' on' : '') + '" data-i="' + i + '">' +
'<span class="alb-tt">' + esc(r.t) + '</span>' +
'<span class="alb-g">' + esc(r.g) + '</span></li>';
}).join('');
const dsc = (typeof ALBUM_DESC === 'object' && ALBUM_DESC[al]) ? ALBUM_DESC[al] : '';
const dEl = $('#albDesc'), mEl = $('#albMore');
dEl.textContent = dsc || '暂无专辑简介';
dEl.classList.toggle('none', !dsc);
dEl.classList.remove('open');
mEl.hidden = dsc.length < 110;
mEl.textContent = '展开全文';
$('#albDescBox').scrollTop = 0;
$('#albUl').scrollTop = 0;
$('#albMask').classList.add('show');
$('#albSheet').classList.add('show');
}
function closeAlbSheet(){
$('#albMask').classList.remove('show');
$('#albSheet').classList.remove('show');
}
$('#albMask').addEventListener('click', closeAlbSheet);
$('#albX').addEventListener('click', closeAlbSheet);
$('#albMore').addEventListener('click', () => {
const d = $('#albDesc'); d.classList.toggle('open');
$('#albMore').textContent = d.classList.contains('open') ? '收起' : '展开全文';
});
document.addEventListener('keydown', e => { if(e.key === 'Escape') closeAlbSheet(); });
$('#albUl').addEventListener('click', e => {
const li = e.target.closest('.alb-row');
if(!li) return;
const i = Number(li.getAttribute('data-i'));
closeAlbSheet();
pick(i);
});
$('#avModeAlbum').addEventListener('click', () => {
if(avState.mode === 'album') return;
avState.mode = 'album';
/* 切换排序只换内容，不挪页面位置，别把正在看的地方甩走 */
const keepY = scTop();
renderArtist(null, {noScroll: true});
scTo(keepY);
});
$('#avModeHot').addEventListener('click', () => {
/* 这颗键在「抽中打乱」之后变成来回切的开关：
乱序（灭）→ 点 → 回到按热度（亮）；再点 → 熄灭，回到刚刚那一套乱序 */
if(avState.mode === 'hot'){
if(avState.shuff){
avState.lastShuff = avState.shuff;
applyAvOrder(null);
return;
}
if(avState.lastShuff){
applyAvOrder(avState.lastShuff);
return;
}
return;
}
avState.mode = 'hot';
avState.shuff = null;
const keepY = scTop();
renderArtist(null, {noScroll: true});
scTo(keepY);
});
var rolling = false;
/* 抽取池 = 列表里此刻真正看得见的那几行。
曲风 / 歌手 / 「全部·随机」都体现在列表里，所以照着列表抽，抽中的一定能被看到、
也能高亮出来；列表空着（比如刚筛出 0 首）才退回按筛选条件算池子 */
function visiblePool(){
const avEl = document.getElementById('artistView');
const inArtist = !!(avEl && !avEl.hidden);
const rows = document.querySelectorAll((inArtist ? '#avList' : '#list') + ' .row');
const out = [];
Array.prototype.forEach.call(rows, function(el){
const i = Number(el.dataset.i);
if(i >= 0 && TRACKS[i]) out.push(TRACKS[i]);
});
if(out.length) return out;
return inArtist ? artistTracks() : pool();
}
/* 抽卡：先在心动条里把封面和歌名快速来回切几轮，最后定格真正抽中的那首。
池子跟着当前作用域走：歌手页里只用这位歌手（再叠上页内选的曲风），列表里用当前筛选 */
function rollPick(){
if(rolling) return;
const p = visiblePool();
if(!p.length){
/* 晃的是整条 .now-wrap：卡片和它那圈描边一起动，不会只剩卡片在里面晃 */
const card = document.querySelector('.now-wrap');
if(card){
card.classList.remove('is-empty-hit');
void card.offsetWidth;
card.classList.add('is-empty-hit');
setTimeout(function(){ card.classList.remove('is-empty-hit'); }, 560);
}
return;
}
let target = p[Math.floor(Math.random() * p.length)];
/* 连点不要在同一个池里抽回同一首 */
if(p.length > 1 && TRACKS.indexOf(target) === state.idx){
for(let k = 0; k < 8 && TRACKS.indexOf(target) === state.idx; k++){
target = p[Math.floor(Math.random() * p.length)];
}
}
const realIdx = TRACKS.indexOf(target);
if(realIdx < 0){ pick(0); return; }
/* 这一池的封面先全部预热（20 首 ≈ 60KB），滚动过程中每拍都能立刻出图 */
p.forEach(function(r){ preloadCover(r.pic, 160); });
const card = document.querySelector('.now');
const cover = card && card.querySelector('.now-cover');
const chEl = cover && cover.querySelector('.ch');
const titleEl = $('#nowTitle'), subEl = $('#nowSub');
if(!card || !cover || !chEl){ pick(realIdx); return; }
rolling = true;
card.classList.add('is-roll');
const btn = document.getElementById('pickBtn'), rbtn = document.getElementById('randomBtn');
if(btn) btn.classList.add('busy');
if(rbtn) rbtn.classList.add('busy');
/* 只改画面，不动 state：列表高亮要等定格后才落 */
function preview(tr, dur){
var d = dur || 170;
/* fast=1 表示这一拍极快，=0 表示很慢；所有动效参数都跟着它走 */
var fast = 1 - Math.min(1, Math.max(0, (d - 30) / 150));
var slow = 1 - fast;
card.style.setProperty('--slot-dur', Math.round(d) + 'ms');
card.style.setProperty('--slot-dir', Math.random() < 0.5 ? '1' : '-1');
card.style.setProperty('--slot-lift', (4 + slow * 11).toFixed(1) + 'px');
card.style.setProperty('--slot-lift2', (6 + slow * 15).toFixed(1) + 'px');
card.style.setProperty('--slot-blur', (0.5 + fast * 2.2).toFixed(2) + 'px');
card.style.setProperty('--slot-veil', (fast * 0.55).toFixed(2) + 'px');
card.style.setProperty('--slot-o', (0.5 - fast * 0.4).toFixed(2));
card.style.setProperty('--slot-scale', (1.02 + slow * 0.09).toFixed(3));
card.style.setProperty('--slot-ease', fast > 0.55
? 'cubic-bezier(.4,.05,.5,1)'          /* 快速段：线性糊过去 */
: 'cubic-bezier(.18,.88,.24,1)');      /* 慢速段：先冲后顿，像落进格子 */
/* 外围光晕：快拍←紧+硬+亮，慢拍→散+柔+淡 */
card.style.setProperty('--aura-o', (0.34 + fast * 0.52).toFixed(2));
card.style.setProperty('--aura-sc', (1.015 + slow * 0.11).toFixed(3));
card.style.setProperty('--aura-soft', (slow * 2.4).toFixed(2) + 'px');
card.style.setProperty('--aura-bloom', Math.round(slow * 14) + 'px');
card.style.setProperty('--aura-bloom2', Math.round(slow * 30) + 'px');
card.style.setProperty('--aura-edge', (0.22 + fast * 0.42).toFixed(2));
card.style.setProperty('--aura-ring-o', (0.38 + fast * 0.36).toFixed(2));
card.style.setProperty('--aura-ring-sc', (1.006 + slow * 0.085).toFixed(3));
/* 每一拍都换一张新图：预热的图是内存里的，换上就能立刻画出来，
不会出现「字已经翻过去了、图还停在上一首」 */
var fresh = tr.pic ? nowCoverImg(tr.pic, 160) : null;
Array.prototype.slice.call(cover.querySelectorAll('img.cv')).forEach(function(n){ n.remove(); });
if(fresh) cover.appendChild(fresh);
chEl.textContent = tr.ch;
titleEl.textContent = tr.t;
subEl.textContent = tr.a + ' · ' + tr.al;
/* 把动画重置掉再放一遍，每换一次就滑一次 */
const anim = [fresh, chEl, card.querySelector('.now-meta')];
anim.forEach(function(el){
if(!el) return;
el.style.animation = 'none';
void el.offsetWidth;
el.style.animation = '';
});
}
function finish(){
card.classList.remove('is-roll');
rolling = false;
if(btn) btn.classList.remove('busy');
if(rbtn) rbtn.classList.remove('busy');
pick(realIdx, true);
/* 抽中之后小猫报一句歌名 */
if(window.catSayPick){ var _ct = TRACKS[realIdx] && TRACKS[realIdx].t; window.catSayPick(_ct); }
}
const steps = 8 + Math.floor(Math.random() * 3);   /* 8~10 轮，每次都不一样 */
let n = 0;
/* 节奏：整体越往后越慢，每一步再乘一个随机系数；中途有概率顿一拍 */
function nextWait(k){
if(k >= steps - 2) return Math.round(115 + Math.random() * 80);  /* 最后两拍稳一点，别抽完还在乱跳 */
var prog = k / steps;
var w = (28 + prog * prog * 165) * (0.55 + Math.random() * 0.75);
if(k > 1 && k < steps - 2 && Math.random() < 0.42) w *= 1.8;
return Math.round(Math.max(26, Math.min(300, w)));
}
(function tick(){
if(n >= steps){ setTimeout(finish, 60 + Math.random() * 90); return; }
var wait = nextWait(n);
preview(p[Math.floor(Math.random() * p.length)], Math.max(28, Math.round(wait * 0.94)));
n++;
setTimeout(tick, wait);
})();
}
function randomPick(){
const p = pool();
if(!p.length) return;
const r = p[Math.floor(Math.random() * p.length)];
pick(TRACKS.indexOf(r));
if(window.catSayPick) window.catSayPick(r.t);
}
/* 卡片右侧 44px 圆钮不再抽歌了：抽歌只由「随机曲目」栏负责，这颗改成切换心动 / 情绪模式。
歌手页里没有模式可切（栏也不带情绪），按钮已在 CSS 里淡掉，这里再拦一道，免得残留点击改状态 */
$('#pickBtn').addEventListener('click', function(){
if(document.body.classList.contains('artist-open')) return;
setMode(state.mode === 'mood' ? 'heart' : 'mood');
});
/* 情绪模式下点卡片 = 回到情绪分类：已经选了情绪就先收掉，没选就让情绪行亮一下把人引过去。
心动模式里点卡片不响应（那颗按钮管切模式，别和点卡片抢） */
(function(){
const card = document.querySelector('.now');
if(!card) return;
card.addEventListener('click', function(e){
if(e.target.closest('#pickBtn')) return;
if(state.mode !== 'mood') return;
if(state.mood !== '全部'){ setMood(state.mood); return; }
const row = document.getElementById('moodRow');
if(!row) return;
row.classList.remove('is-call');
void row.offsetWidth;
row.classList.add('is-call');
setTimeout(function(){ row.classList.remove('is-call'); }, 640);
});
})();
$('#randomBtn').addEventListener('click', rollPick);
/* ===== 小猫说话：点它随机一句；抽中歌之后报歌名 =====
气泡 2.6s 自己收，抽中那句留 3.4s；连点时只留最新那句，不排队 */
(function(){
var el = document.getElementById('cat'), bub = document.getElementById('catBub');
if(!el || !bub) return;
var IDLE = [
'想听点什么？',
'434 首，我都在呢。',
'今天也好好听歌。',
'要不要我帮你挑一首？',
'别急，好歌会自己来。',
'我在听你。',
'随便点一首吧，哪首都不亏。',
'把心情交给我就好。'
];
var tId = 0;
window.catSay = function(txt, ms){
bub.textContent = txt;
bub.classList.add('is-on');
clearTimeout(tId);
tId = setTimeout(function(){ bub.classList.remove('is-on'); }, ms || 2600);
};
window.catSayPick = function(title){
var t = title || '';
var lines = t ? [
'就它了 · 《' + t + '》',
'这首给你：《' + t + '》',
'《' + t + '》，听三遍再走。'
] : ['就它了。', '这首给你。'];
window.catSay(lines[Math.floor(Math.random() * lines.length)], 3400);
};
function hop(){
el.classList.remove('is-hop');
void el.offsetWidth;
el.classList.add('is-hop');
setTimeout(function(){ el.classList.remove('is-hop'); }, 560);
}
el.addEventListener('click', function(e){
e.stopPropagation();
hop();
window.catSay(IDLE[Math.floor(Math.random() * IDLE.length)]);
});
el.addEventListener('animationend', function(e){
if(e.animationName === 'catHop') el.classList.remove('is-hop');
});
})();
/* 「随机曲目」按钮自己的选中反馈 */
$('#randomBtn').addEventListener('click', function(){
const b = this;
b.classList.remove('is-hit');
void b.offsetWidth;
b.classList.add('is-hit');
setTimeout(() => b.classList.remove('is-hit'), 760);
});
/* 按下：光点从手指落点起，胶囊先被压进去 */
(function(){
const b = document.getElementById('randomBtn');
if(!b) return;
const press = () => b.classList.add('is-press');
const release = () => b.classList.remove('is-press');
b.addEventListener('pointerdown', press, { passive: true });
b.addEventListener('pointerup', release, { passive: true });
b.addEventListener('pointercancel', release, { passive: true });
b.addEventListener('pointerleave', release, { passive: true });
})();
/* 小按钮的点击微光，可重放 */
function flashPill(el, ms){
if(!el) return;
el.classList.remove('is-hit');
void el.offsetWidth;
el.classList.add('is-hit');
setTimeout(() => el.classList.remove('is-hit'), ms || 580);
}
/* 清掉曲风 / 歌手 / 搜索三种筛选 */
function dropQuery(){
if(!state.query) return;
state.query = '';
const si = $('#search');
if(si) si.value = '';
if(window.__dadaSearchClose) window.__dadaSearchClose();
}
function clearFilters(){
state.tag = '全部';
state.artist = '全部';
state.query = '';
const s = $('#search');
if(s) s.value = '';
if(window.__dadaSearchClose) window.__dadaSearchClose();
renderChips();
}
/* 把排序 / 索引状态一起复位，回到纯净的「随机推荐」或「全部歌曲」 */
function resetView(showAll){
state.showAll = !!showAll;
state.hotSort = false;
const bar = $('#alphaBar');
if(bar){ bar.classList.remove('on'); bar.innerHTML = ''; }
const ab = $('#alphaBtn');
if(ab) ab.classList.remove('on');
}
/* 「按字母 / 按热度」是一组二选一，任何时刻最多亮一个：
mode='alpha' → 字母表展开、按字母点亮、列表按字母分组
mode='hot'   → 字母表收起（分组头跟着隐去）、按热度点亮、列表按热度排
按钮的亮灭最后由 renderList 按状态统一刷一遍，这里只管状态和字母表的开合 */
function setAlphaMode(mode){
const bar = $('#alphaBar');
const isAlpha = mode !== 'hot';
state.hotSort = !isAlpha;
if(bar){
bar.classList.toggle('on', isAlpha);
/* 换档了，上一档点过的那个字母不再算数，先把手印清掉（renderList 重建时也就不会复活） */
Array.from(bar.querySelectorAll('button.on')).forEach(b => b.classList.remove('on'));
}
renderList();
/* 换档只换列表内容；人已经在列表里，就把列表首位（该档排序第一首）露出来 */
toListHome('smooth');
}
$('#backBtn').addEventListener('click', navBack);
/* 列表头在文档里的自然位置：临时摘掉 sticky 量一次（点击时才调用，不会掉帧） */
function headLayoutTop(){
const h = document.querySelector('.list-head');
if(!h) return 0;
const old = h.style.position;
h.style.position = 'relative';
const y = h.getBoundingClientRect().top + window.pageYOffset;
h.style.position = old;
return y;
}
/* 点「全部」/「随机」后不再把页面上拉：固定区一旦吸住（玻璃铺开），人已经在列表里，
点完只换列表内容，位置原地不动。以前这里调 toListHome('smooth')，而它只在
「已经在列表头下面」才动作，实际效果就是「一吸住就必定被拉回列表头」 */
function pinHeadTop(){
/* 换档之后列表要露出「排序第一首」：页面已经滚进列表里（吸住）就平滑回到列表头，
还在页头 / 诗句那一段（没吸住）就原地不动，不把人往上拽 */
toListHome('smooth');
}
/* ===== 「全部 / 随机」拨片：一件器件，两端 = showAll 的两个值 ===== */
function paintModeSwitch(showAll){
const ms = $('#modeSwitch');
if(!ms) return;
ms.classList.toggle('is-rand', !showAll);
ms.setAttribute('aria-checked', showAll ? 'false' : 'true');
}
/* 拨到随机端那一下：凹槽里扫一道暖白光，滑块的橙晕散开再收 */
function switchWarm(){
const ms = $('#modeSwitch');
if(!ms) return;
ms.classList.remove('is-warm');
void ms.offsetWidth;
ms.classList.add('is-warm');
clearTimeout(ms._warmT);
ms._warmT = setTimeout(function(){ ms.classList.remove('is-warm'); }, 640);
}
function applyShowAll(showAll, warm){
showAll = !!showAll;
const ms = $('#modeSwitch');
if(ms) ms.classList.remove('is-warm');
if(showAll){
/* 只在当前分类里展开全部：曲风 / 歌手 / 搜索条件都留着 */
resetView(true);
/* 进「全部歌曲」就顺手把字母索引点亮，列表直接按字母排好 */
const bar = $('#alphaBar');
if(bar) bar.classList.add('on');
renderList();
pinHeadTop();
const ab = $('#alphaBtn');
if(ab){ ab.classList.add('on'); flashPill(ab, 620); }
} else {
/* 「随机」= 回到这一签的 20 首。种子没变、分类没变，抽出来的就是原来那一批，
所以切走再切回来拨它也不会换歌；要换只能按「换一批」 */
dropQuery();
const before = batchKey(state.batch || []);
resetView(false);
shuffleBatch();
batchIn = batchKey(state.batch) !== before;
renderList();
pinHeadTop();
if(warm) switchWarm();
}
}
(function modeSwitchDrag(){
const ms = document.getElementById('modeSwitch');
if(!ms) return;
const th = ms.querySelector('.ms-thumb');
let pid = null, sx = 0, base = 0, span = 1, moved = false, cur = 0;
function travel(){
return Math.max(1, ms.clientWidth - th.offsetWidth - 6);
}
function isRand(){ return ms.classList.contains('is-rand'); }
ms.addEventListener('pointerdown', function(e){
if(e.button) return;
pid = e.pointerId; sx = e.clientX; span = travel();
base = isRand() ? span : 0; cur = base; moved = false;
ms.classList.add('is-drag');
try{ ms.setPointerCapture(pid); }catch(_){}
try{ ms.focus({preventScroll:true}); }catch(_){}
e.preventDefault();
});
ms.addEventListener('pointermove', function(e){
if(pid === null || e.pointerId !== pid) return;
const dx = e.clientX - sx;
if(Math.abs(dx) > 3) moved = true;
cur = Math.max(0, Math.min(span, base + dx));
th.style.transform = 'translate3d(' + cur + 'px,0,0)';
});
function finish(e, cancelled){
if(pid === null || (e && e.pointerId !== undefined && e.pointerId !== pid)) return;
pid = null;
ms.classList.remove('is-drag');
if(cancelled){
th.style.transform = '';
return;
}
let target;
if(moved){
target = cur > span / 2;                 /* 拖过一半就吸附到那一端 */
} else {
const r = ms.getBoundingClientRect();
target = (e.clientX - r.left) > r.width / 2;   /* 点右半 = 随机，点左半 = 全部 */
}
if(target !== isRand()){
applyShowAll(!target, target);
}
/* 松手后把内联位移交还给类，让它在 .34s 里弹到该在的位置 */
requestAnimationFrame(function(){ th.style.transform = ''; });
}
ms.addEventListener('pointerup', function(e){ finish(e, false); });
ms.addEventListener('pointercancel', function(e){ finish(e, true); });
ms.addEventListener('lostpointercapture', function(){ if(pid !== null){ pid = null; ms.classList.remove('is-drag'); th.style.transform = ''; } });
ms.addEventListener('keydown', function(e){
if(e.key === ' ' || e.key === 'Enter'){
e.preventDefault();
applyShowAll(isRand(), !isRand());
}
});
})();
$('#shuffleBtn').addEventListener('click', function(){
flashPill(this);
/* 点完亮起玻璃呼吸，2.6 秒后自己淡出，手感和「按字母」一致 */
const self = this;
self.classList.add('on');
clearTimeout(self._onT);
self._onT = setTimeout(function(){ self.classList.remove('on'); }, 2600);
dropQuery();
reseed();          /* 换一批 = 换签，所有分类的批次一起换 */
shuffleBatch();
batchIn = true;
renderList();
/* 换一批后列表首位要是新排序的第一首，不能停在原来滑到一半的地方 */
toListHome('smooth');
});
$('#alphaBtn').addEventListener('click', function(){
flashPill(this, 620);
const bar = $('#alphaBar');
if(!bar) return;
/* 现在是不是已经站在「按字母」这一档 */
const wasAlpha = bar.classList.contains('on') && !state.hotSort;
/* 随机态下点它：先切到「当前分类的全部」，字母索引才有意义 */
if(!state.showAll){
resetView(true);
renderList();
}
/* 已经亮着再点一下，不停在这里，直接切到「按热度」；否则回到「按字母」 */
setAlphaMode(wasAlpha ? 'hot' : 'alpha');
});
$('#hotBtn').addEventListener('click', function(){
flashPill(this, 620);
const bar = $('#alphaBar');
const wasHot = !!(bar && !bar.classList.contains('on') && state.hotSort);
if(!state.showAll){
/* 切到当前分类的全部，再按热度排 */
resetView(true);
renderList();
}
/* 已经亮着再点一下，回到「按字母」；否则切到「按热度」 */
setAlphaMode(wasHot ? 'alpha' : 'hot');
});
$('#alphaBar').addEventListener('click', (e) => {
const b = e.target.closest('button');
if(!b) return;
const l = b.getAttribute('data-l');
const grp = Array.from(document.querySelectorAll('#list .grp')).find(g => g.textContent === l);
const row = grp || Array.from(document.querySelectorAll('#list li.row')).find(li => li.getAttribute('data-l') === l);
if(!row) return;
/* 跳转落点：让歌曲里的字母分组行正好贴在字母条（字母表格）下沿，不被压住 */
const headEl = document.querySelector('.list-head');
const abar = $('#alphaBar');
const abarH = abar ? abar.offsetHeight : 0;
const tbV = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb'));
const tbPx = isFinite(tbV) ? tbV : 0;
const headh = headEl ? headEl.offsetHeight : 0;
/* 字母条紧贴在固定栏下方（sticky 会把它钳在 tb+headh 处），所以下沿 = tb + 固定栏高 + 字母条高 */
/* 面板和字母条都钉在滚动区外面，落点不用再让出它们的高度 */
const nowY = scTop();
const y = absTop(row) - 2;
/* 跨几千像素的平滑动效又慢又飘，远距离直接落位，近距离才滑 */
const far = Math.abs(y - nowY) > 1200;
scTo(y, far ? 'auto' : 'smooth');
Array.from(document.querySelectorAll('#alphaBar button')).forEach(x => x.classList.remove('on'));
b.classList.add('on');
/* 手机上一行放不下全部字母，把点到的那个横向滑到视野里 */
if(abar && abar.scrollWidth > abar.clientWidth){
abar.scrollTo({left: Math.max(0, b.offsetLeft - 70), behavior: 'smooth'});
}
});
const SORT_SEQ = ['default', 'len'];
const SORT_LABEL = {default:'按推荐', len:'按字数'};
$('#sortBtn').addEventListener('click', function(){
flashPill(this, 560);
const i = SORT_SEQ.indexOf(state.sortMode);
state.sortMode = SORT_SEQ[(i + 1) % SORT_SEQ.length];
$('#sortLabel').textContent = SORT_LABEL[state.sortMode];
renderList();
/* 和「按字母 / 按热度」一样：换档后露出排序第一首 */
toListHome('smooth');
});
document.addEventListener('keydown', e => {
if(e.code === 'Space' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)){
e.preventDefault();
randomPick();
}
});
window.addEventListener('resize', function(){ lockBg(); });
window.addEventListener('orientationchange', () => { bgLockW = 0; setTimeout(lockBg, 120); });
/* ===== 首屏留白：纯 CSS 固定高度，不再用脚本量算，避免加载时高度跳动 ===== */
/* ===== 初始化 ===== */
/* v101：昼夜切换按钮已经去掉，页面固定一套「粉」主题（走 light 那套变量）。
老用户 localStorage 里可能还存着 'dark'，这里一律压回 light，别让记忆把主题翻回去 */
try{ localStorage.removeItem('night-theme'); }catch(err){}
document.documentElement.setAttribute('data-theme', 'light');
lockBg();
initClouds();
sizeAmb();
renderChips();
shuffleBatch();
renderList();
setNow();
drawClouds(0);
requestAnimationFrame(loop);
/* ================= 管理员界面 ================= */
(function(){
var ADMIN_PASS = 'dadamoon7413';
var K_SONGS = 'dada-songs-v2', K_HIDDEN = 'dada-hidden-v2', K_COPY = 'dada-copy-v1';
var COPY_DEF = {
nameSc: 'Dada',
nameCn: '· 歌单',
sub: 'Song List',
kicker: 'Private Playlist',
quote: 'Love can touch us one time\nand last for a lifetime.\nAnd never let go till we’re gone.',
footL: 'Dada · 歌单',
footR: 'Some songs only make sense at night.'
};
var COPY = Object.assign({}, COPY_DEF, admRead(K_COPY, {}) || {});
/* 标题里原来的「の」统一换成间隔点：管理员界面存过旧文案的也一起迁过来 */
if (COPY.nameCn && COPY.nameCn.indexOf('の') === 0) COPY.nameCn = '·' + COPY.nameCn.slice(1);
if (COPY.footL && COPY.footL.indexOf('の') > -1) COPY.footL = COPY.footL.replace('の', '·');
var qs = function(s){ return document.querySelector(s); };
/* 把存档文案写回页面 */
(function applyCopy(){
function put(sel, v){ var el = qs(sel); if(el && v != null) el.textContent = v; }
put('#nameSc', COPY.nameSc);
put('#nameCn', COPY.nameCn);
put('#siteSub', COPY.sub);
put('#siteKicker', COPY.kicker);
put('#footL', COPY.footL);
put('#footR', COPY.footR);
var lines = String(COPY.quote).split('\n').filter(function(l){ return l.trim() !== ''; });
qs('#ghostQuote').innerHTML = lines.map(function(l){
return '<span>' + String(l).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>';
}).join('');
})();
var mask = document.createElement('div');
mask.className = 'adm-mask';
mask.hidden = true;
/* 遮罩与面板渐入渐隐，关闭时等淡出结束再收起来 */
function showMask(){
mask.hidden = false;
mask.classList.remove('show');
requestAnimationFrame(function(){ requestAnimationFrame(function(){ mask.classList.add('show'); }); });
}
function hideMask(){
if(mask.hidden) return;
mask.classList.remove('show');
setTimeout(function(){ if(!mask.classList.contains('show')) mask.hidden = true; }, 240);
}
mask.innerHTML = `
<div class="adm-panel">
<div class="adm-gate" id="admGate">
<button class="adm-x adm-gate-x" id="admGateClose" aria-label="返回">&lt;</button>
<p class="adm-gate-t">管理员口令</p>
<input id="admPass" type="password" autocomplete="off" inputmode="text" placeholder="输入口令">
<p class="adm-err" id="admErr">口令不对，再想想</p>
<button class="adm-primary" id="admEnter">进入</button>
</div>
<div class="adm-main" id="admMain" hidden>
<header class="adm-head">
<b>管理员</b>
<nav class="adm-tabs">
<button data-tab="songs" class="on">曲目</button>
<button data-tab="copy">文案</button>
</nav>
<button class="adm-x" id="admClose" aria-label="返回">&lt;</button>
</header>
<section class="adm-body" id="tabSongs">
<div class="adm-bar">
<input id="admSearch" placeholder="搜索歌名 / 歌手 / 专辑">
<button class="adm-mini" id="admAdd">＋ 新增一首</button>
<span class="adm-dim" id="admCount"></span>
</div>
<div class="adm-list" id="admList"></div>
</section>
<section class="adm-body" id="tabCopy" hidden>
<label class="adm-f"><span>站名（花体）</span><input id="cNameSc"></label>
<label class="adm-f"><span>站名（中文）</span><input id="cNameCn"></label>
<label class="adm-f"><span>副标题</span><input id="cSub"></label>
<label class="adm-f"><span>小标题 kicker</span><input id="cKicker"></label>
<label class="adm-f"><span>留白英文（每行一句）</span><textarea id="cQuote" rows="3"></textarea></label>
<label class="adm-f"><span>页脚左侧</span><input id="cFootL"></label>
<label class="adm-f"><span>页脚右侧</span><input id="cFootR"></label>
<label class="adm-f"><span>发布 token（只存本机）</span><input id="cToken" type="password" autocomplete="off" placeholder="ghp_… 填了才能发布到所有设备"></label>
</section>
<footer class="adm-foot">
<span class="adm-note" id="admNote"></span>
<button class="adm-ghost" id="admReset">恢复默认</button>
<button class="adm-primary" id="admSave">保存并发布</button>
</footer>
</div>
</div>`;
document.body.appendChild(mask);
var draft = null;
/* 分类选项：标准三类在前，数据里出现过的新分类自动追加 */
var GENRE_LIST = (function(){
var base = ['说唱', '流行', 'R&B'];
var extra = [];
SONG_SRC.forEach(function(r){
if(r[4] && base.indexOf(r[4]) < 0 && extra.indexOf(r[4]) < 0) extra.push(r[4]);
});
return base.concat(extra);
})();
function esc(s){
return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}
function renderRows(){
var q = (qs('#admSearch').value || '').trim().toLowerCase();
var html = '';
draft.forEach(function(d, i){
if(q && (d.t + ' ' + d.a + ' ' + d.al).toLowerCase().indexOf(q) < 0) return;
html += '<div class="adm-row' + (d.hidden ? ' off' : '') + '" data-i="' + i + '">'
+ '<input class="adm-in t" data-k="t" value="' + esc(d.t) + '" placeholder="歌名">'
+ '<input class="adm-in a" data-k="a" value="' + esc(d.a) + '" placeholder="歌手">'
+ '<input class="adm-in al" data-k="al" value="' + esc(d.al) + '" placeholder="专辑">'
+ '<select class="adm-sel" data-k="g">'
+ GENRE_LIST.map(function(g){
return '<option' + (d.g === g ? ' selected' : '') + '>' + esc(g) + '</option>';
}).join('')
+ '</select>'
+ '<button data-act="hide">' + (d.hidden ? '已隐藏' : '显示中') + '</button>'
+ '<button data-act="del">删</button>'
+ '</div>';
});
qs('#admList').innerHTML = html || '<p class="adm-dim">没有匹配的曲目</p>';
qs('#admCount').textContent = '共 ' + draft.length + ' 首 · 隐藏 ' + draft.filter(function(d){ return d.hidden; }).length + ' 首';
}
function fillCopyForm(){
qs('#cNameSc').value = COPY.nameSc;
qs('#cNameCn').value = COPY.nameCn;
qs('#cSub').value = COPY.sub;
qs('#cKicker').value = COPY.kicker;
qs('#cQuote').value = COPY.quote;
qs('#cFootL').value = COPY.footL;
qs('#cFootR').value = COPY.footR;
/* 已存的 token 不再回填到输入框：面板被他人看到时不至于把 PAT 明文摆出来；
留空即沿用本机已存的那份 */
try{
if(localStorage.getItem('dada-gh-token')){
var tk = qs('#cToken');
if(tk){ tk.value = ''; tk.placeholder = '已保存到本机（留空沿用，重填则覆盖）'; }
}
}catch(e){}
}
function readCopyForm(){
return {
nameSc: qs('#cNameSc').value,
nameCn: qs('#cNameCn').value,
sub: qs('#cSub').value,
kicker: qs('#cKicker').value,
quote: qs('#cQuote').value,
footL: qs('#cFootL').value,
footR: qs('#cFootR').value
};
}
function showTab(name){
qs('#tabSongs').hidden = name !== 'songs';
qs('#tabCopy').hidden = name !== 'copy';
Array.prototype.forEach.call(mask.querySelectorAll('.adm-tabs button'), function(b){
b.classList.toggle('on', b.dataset.tab === name);
});
}
/* 口令通过后：记住这台设备已解锁，并把顶栏「管理」按钮放出来 */
var K_OK = 'dada-adm-ok';
function unlockEntry(){
try{ localStorage.setItem(K_OK, '1'); }catch(e){}
var b = qs('#admEntryBtn');
if(b) b.hidden = false;
}
(function(){ try{ if(localStorage.getItem(K_OK) === '1') unlockEntry(); }catch(e){} })();
function openGate(){
qs('#admGate').hidden = false;
qs('#admMain').hidden = true;
qs('.adm-panel').classList.remove('grow');
qs('#admErr').classList.remove('on');
qs('#admPass').value = '';
showMask();
setTimeout(function(){ qs('#admPass').focus(); }, 80);
}
function openPanel(){
draft = SONG_SRC.map(function(r){
return {
t: r[0], a: r[1], al: r[2], pic: r[3], g: r[4], m: r[5],
hidden: ADMIN_HIDDEN.indexOf(r[0] + '\u0001' + r[1]) >= 0
};
});
qs('#admSearch').value = '';
qs('#admGate').hidden = true;
qs('#admMain').hidden = false;
qs('.adm-panel').classList.add('grow');
showMask();
fillCopyForm();
renderRows();
showTab('songs');
var note = qs('#admNote');
if(note){
note.textContent = (location.protocol === 'http:' || location.protocol === 'https:')
? '保存后写进服务器，所有设备打开都是这一版'
: '保存会写进本机服务（端口 8000），手机打开就是这一版；服务没开时先存在本机，下次打开自动补传';
}
}
function tryEnter(){
if(qs('#admPass').value.trim() === ADMIN_PASS){
unlockEntry();
openPanel();
} else {
qs('#admErr').classList.add('on');
qs('#admPass').select();
}
}
qs('#admEnter').addEventListener('click', tryEnter);
qs('#admPass').addEventListener('keydown', function(e){ if(e.key === 'Enter') tryEnter(); });
qs('#admClose').addEventListener('click', function(){ hideMask(); });
qs('#admGateClose').addEventListener('click', function(){ hideMask(); });
mask.addEventListener('click', function(e){ if(e.target === mask) hideMask(); });
Array.prototype.forEach.call(mask.querySelectorAll('.adm-tabs button'), function(b){
b.addEventListener('click', function(){ showTab(b.dataset.tab); });
});
qs('#admSearch').addEventListener('input', renderRows);
qs('#admList').addEventListener('input', function(e){
var inp = e.target;
if(!inp.dataset || !inp.dataset.k || inp.tagName !== 'INPUT') return;
var row = inp.closest('.adm-row');
if(!row) return;
draft[+row.dataset.i][inp.dataset.k] = inp.value;
});
qs('#admList').addEventListener('change', function(e){
var sel = e.target;
if(sel.tagName !== 'SELECT') return;
var row = sel.closest('.adm-row');
if(!row) return;
draft[+row.dataset.i].g = sel.value;
});
qs('#admList').addEventListener('click', function(e){
var btn = e.target.closest('button[data-act]');
if(!btn) return;
var row = btn.closest('.adm-row');
var i = +row.dataset.i;
if(btn.dataset.act === 'hide'){
draft[i].hidden = !draft[i].hidden;
} else if(btn.dataset.act === 'del'){
if(!confirm('删除《' + draft[i].t + '》？点“保存并刷新”后生效')) return;
draft.splice(i, 1);
}
renderRows();
});
qs('#admAdd').addEventListener('click', function(){
draft.unshift({ t: '新的一首', a: '', al: '', pic: '', g: '流行', m: '', hidden: false });
qs('#admSearch').value = '';
renderRows();
var first = qs('#admList .adm-row input.t');
if(first){ first.focus(); first.select(); }
});
qs('#admSave').addEventListener('click', function(){
var arr = draft.map(function(d){ return [d.t, d.a, d.al, d.pic, d.g, d.m]; });
var hid = draft.filter(function(d){ return d.hidden; }).map(function(d){ return d.t + '\u0001' + d.a; });
var copy = readCopyForm();
var ts = Date.now();
try{
localStorage.setItem(K_SONGS, JSON.stringify(arr));
localStorage.setItem(K_HIDDEN, JSON.stringify(hid));
localStorage.setItem(K_COPY, JSON.stringify(copy));
localStorage.setItem('dada-dirty', '1');
localStorage.setItem('dada-expect', String(ts));
}catch(err){
alert('保存失败：这个浏览器不允许本地存储');
return;
}
var btn = this;
btn.disabled = true;
var payload = JSON.stringify({ songs: arr, hidden: hid, copy: copy, updated: ts });
var token = '';
try{ token = (qs('#cToken').value || '').trim(); }catch(e){}
if(!token){ try{ token = (localStorage.getItem('dada-gh-token') || '').trim(); }catch(e){} }
if(token){ try{ localStorage.setItem('dada-gh-token', token); }catch(e){} }
/* 填了 token：直接把 admin.json 写回仓库，Pages 一更新所有设备都变 */
if(token){ publishToGitHub(token, payload, btn); return; }
btn.textContent = '正在保存…';
var xhr = new XMLHttpRequest();
xhr.open('POST', ADM_API, true);
xhr.setRequestHeader('Content-Type', 'application/json');
xhr.onload = function(){
if(xhr.status === 200){ try{ localStorage.setItem('dada-dirty', '0'); }catch(e){} }
location.reload();
};
xhr.onerror = function(){
alert('没连上服务器，改动只在这台设备；填上发布 token 才能同步到所有设备');
location.reload();
};
xhr.send(payload);
});
/* 把歌单写进仓库的 admin.json：先取 sha，再 PUT 覆盖 */
function utf8b64(str){
var bytes = new TextEncoder().encode(str), bin = '';
for(var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
return btoa(bin);
}
function gh(method, path, body, token, cb){
var x = new XMLHttpRequest();
x.open(method, 'https://api.github.com' + path, true);
x.setRequestHeader('Authorization', 'Bearer ' + token);
x.setRequestHeader('Accept', 'application/vnd.github+json');
if(body) x.setRequestHeader('Content-Type', 'application/json');
x.onload = function(){ cb(x.status, x.responseText || ''); };
x.onerror = function(){ cb(0, ''); };
x.send(body ? JSON.stringify(body) : null);
}
function publishToGitHub(token, payload, btn){
var note = qs('#admNote');
btn.textContent = '发布中…';
if(note) note.textContent = '正在写入仓库…';
var repo = '/repos/mudmusic/mudmusic.github.io/contents/admin.json';
gh('GET', repo + '?ref=main&_=' + Date.now(), null, token, function(st, txt){
var sha = null;
if(st === 200){ try{ sha = JSON.parse(txt).sha; }catch(e){} }
else if(st !== 404){
if(note) note.textContent = 'token 或仓库不对（' + st + '）';
btn.disabled = false; btn.textContent = '保存并发布';
return;
}
var body = {
message: '歌单：管理员保存 ' + new Date().toLocaleString('zh-CN'),
content: utf8b64(payload),
branch: 'main'
};
if(sha) body.sha = sha;
gh('PUT', repo, body, token, function(st2, txt2){
if(st2 === 200 || st2 === 201){
alert('已发布，约 1 分钟后所有设备打开都是这一版');
location.reload();
} else {
if(note) note.textContent = '发布失败（' + st2 + '）：' + String(txt2).slice(0, 80);
btn.disabled = false; btn.textContent = '保存并发布';
}
});
});
}
qs('#admReset').addEventListener('click', function(){
if(!confirm('恢复默认？所有改动（歌单和文案）都会被清空')) return;
[K_SONGS, K_HIDDEN, K_COPY].forEach(function(k){
try{ localStorage.removeItem(k); }catch(err){}
});
try{ localStorage.setItem('dada-dirty', '0'); }catch(err){}
var xhr = new XMLHttpRequest();
xhr.open('POST', ADM_API, true);
xhr.setRequestHeader('Content-Type', 'application/json');
xhr.onload = function(){ location.reload(); };
xhr.onerror = function(){ location.reload(); };
xhr.send(JSON.stringify({ clear: true }));
});
/* 入口：顶栏「管理」只在口令通过后出现；页脚左侧文字连点三次 / ?admin=1 / Shift+Alt+A 唤出口令 */
(function bindEntry(){
var hits = 0, last = 0;
var btn = qs('#admEntryBtn');
if(btn) btn.addEventListener('click', function(){
var ok = false;
try{ ok = localStorage.getItem(K_OK) === '1'; }catch(e){}
if(ok) openPanel(); else openGate();
});
var el = qs('#footL');
if(el){
el.addEventListener('click', function(){
var now = Date.now();
hits = (now - last < 900) ? hits + 1 : 1;
last = now;
if(hits >= 3){ hits = 0; openGate(); }
});
}
if(/[?&]admin=1/.test(location.search) || location.hash === '#admin') openGate();
document.addEventListener('keydown', function(e){
if(e.altKey && e.shiftKey && (e.key === 'A' || e.key === 'a')){ e.preventDefault(); openGate(); }
});
})();
})();
