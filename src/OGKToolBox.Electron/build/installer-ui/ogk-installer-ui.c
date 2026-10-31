/* NSIS presentation only. NSIS retains installation, elevation and navigation.
 * The existing Win32 controls keep their keyboard/accessibility behavior.
 * Build as an x86 Unicode NSIS plug-in; no third-party UI runtime is required. */
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <stdlib.h>
#include <wchar.h>

typedef struct Stack { struct Stack *next; WCHAR text[1]; } Stack;
typedef struct Extra {
  void *flags;
  int (__stdcall *execute)(int, HWND);
  void (__stdcall *validate)(WCHAR *);
  int (__stdcall *registerCallback)(HMODULE, UINT_PTR (__cdecl *)(int));
} Extra;

#define CANVAS RGB(247,249,252)
#define INK RGB(38,50,68)
#define MUTED RGB(101,115,134)
#define BORDER RGB(203,211,222)
#define ORANGE RGB(217,76,27)
#define TIMER_ID 0x4f47
#define MOTION_TIMER_ID 0x4f48
#define COVER_TIMER_ID 0x4f49
#define PAGE_READY (WM_APP+34)
#define NSIS_PAGE_NEXT (WM_USER+8)
#define MINIMIZE_ID 0x7301
#define CLOSE_ID 0x7302
#define WELCOME_NOTE 0x7402
#define FINISH_TITLE 0x7403
#define PROGRESS_NOTE 0x7404
#define PALE_ORANGE RGB(255,243,236)
#define SUCCESS RGB(34,123,81)
#define PBM_SETPOS (WM_USER+2)
#define PBM_GETRANGE (WM_USER+7)
#define PBM_GETPOS (WM_USER+8)
#define PBM_SETBARCOLOR (WM_USER+9)

static HMODULE module;
static HWND outer, currentPage;
static HWND transitionCover;
static HBITMAP transitionBitmap;
static HBITMAP motionSource;
static HICON brandIcon;
static HFONT bodyFont, titleFont, smallFont;
static HBRUSH canvasBrush, surfaceBrush;
static int dpi = 96;
static DWORD motionStart;
static BOOL useMotion=TRUE;
static BOOL composingFinal;
static double entrance(void) {
  double progress=(GetTickCount()-motionStart)/230.0,remaining;
  if(composingFinal||!useMotion||progress>=1.0) return 1.0;
  remaining=1.0-progress; return 1.0-remaining*remaining*remaining;
}
typedef struct { float x,y,width,height; } FloatRect;
typedef struct { UINT version; void *debug; BOOL suppressThread,suppressCodecs; } GdiStartup;
static HMODULE gdiPlus;
static ULONG_PTR gdiToken;
static void *fontFamily;
static int (WINAPI *gStartup)(ULONG_PTR*,const GdiStartup*,void*);
static void (WINAPI *gShutdown)(ULONG_PTR);
static int (WINAPI *gGraphics)(HDC,void**), (WINAPI *gDeleteGraphics)(void*);
static int (WINAPI *gTextHint)(void*,int);
static int (WINAPI *gFamily)(const WCHAR*,void*,void**), (WINAPI *gDeleteFamily)(void*);
static int (WINAPI *gFont)(void*,float,int,int,void**), (WINAPI *gDeleteFont)(void*);
static int (WINAPI *gBrush)(DWORD,void**), (WINAPI *gDeleteBrush)(void*);
static int (WINAPI *gFormat)(int,WORD,void**), (WINAPI *gDeleteFormat)(void*);
static int (WINAPI *gAlign)(void*,int), (WINAPI *gLineAlign)(void*,int);
static int (WINAPI *gHotkey)(void*,int), (WINAPI *gTrim)(void*,int);
static int (WINAPI *gDrawString)(void*,const WCHAR*,int,void*,const FloatRect*,void*,void*);
static int px(int value);
static void roundRegion(HWND window,int radius);
static void paintMotionFrame(void);
static void subclass(HWND window,WNDPROC procedure);
static LRESULT CALLBACK coverProc(HWND window,UINT message,WPARAM w,LPARAM l);
static void initText(void) {
  GdiStartup startup={1,NULL,FALSE,FALSE};
  gdiPlus=LoadLibraryW(L"gdiplus.dll"); if(!gdiPlus) return;
#define LOAD(VAR,NAME) VAR=(void*)GetProcAddress(gdiPlus,NAME); if(!VAR) return
  LOAD(gStartup,"GdiplusStartup"); LOAD(gShutdown,"GdiplusShutdown");
  LOAD(gGraphics,"GdipCreateFromHDC"); LOAD(gDeleteGraphics,"GdipDeleteGraphics");
  LOAD(gTextHint,"GdipSetTextRenderingHint"); LOAD(gFamily,"GdipCreateFontFamilyFromName");
  LOAD(gDeleteFamily,"GdipDeleteFontFamily"); LOAD(gFont,"GdipCreateFont"); LOAD(gDeleteFont,"GdipDeleteFont");
  LOAD(gBrush,"GdipCreateSolidFill"); LOAD(gDeleteBrush,"GdipDeleteBrush");
  LOAD(gFormat,"GdipCreateStringFormat"); LOAD(gDeleteFormat,"GdipDeleteStringFormat");
  LOAD(gAlign,"GdipSetStringFormatAlign"); LOAD(gLineAlign,"GdipSetStringFormatLineAlign");
  LOAD(gHotkey,"GdipSetStringFormatHotkeyPrefix"); LOAD(gTrim,"GdipSetStringFormatTrimming");
  LOAD(gDrawString,"GdipDrawString");
#undef LOAD
  if(gStartup(&gdiToken,&startup,NULL)!=0) return;
  if(gFamily(L"Microsoft YaHei UI",NULL,&fontFamily)!=0) gFamily(L"Segoe UI",NULL,&fontFamily);
}
static void drawText(HDC dc,const WCHAR *value,RECT r,int size,int bold,COLORREF ink,int center,int wrap) {
  void *graphics=NULL,*font=NULL,*brush=NULL,*format=NULL;
  if(fontFamily && gGraphics(dc,&graphics)==0 && gFont(fontFamily,(float)px(size),bold,2,&font)==0) {
    FloatRect layout={(float)r.left,(float)r.top,(float)(r.right-r.left),(float)(r.bottom-r.top)};
    DWORD color=0xff000000|(GetRValue(ink)<<16)|(GetGValue(ink)<<8)|GetBValue(ink);
    gTextHint(graphics,5); gBrush(color,&brush); gFormat(wrap?0:0x1000,0,&format);
    gAlign(format,center?1:0); gLineAlign(format,center||!wrap?1:0); gHotkey(format,center?1:0); gTrim(format,3);
    gDrawString(graphics,value,-1,font,&layout,format,brush);
  } else {
    SelectObject(dc,size>=22?titleFont:(size<=12?smallFont:bodyFont));
    SetBkMode(dc,TRANSPARENT); SetTextColor(dc,ink);
    DrawTextW(dc,value,-1,&r,(wrap?DT_WORDBREAK:DT_SINGLELINE|DT_VCENTER)|(center?DT_CENTER:DT_LEFT));
  }
  if(format) gDeleteFormat(format); if(brush) gDeleteBrush(brush);
  if(font) gDeleteFont(font); if(graphics) gDeleteGraphics(graphics);
}
static const WCHAR *oldProcKey=L"OGK.PreviousProcedure";
static const WCHAR *hoverKey=L"OGK.Hover";
static const WCHAR *barColorKey=L"OGK.BarColor";
static int px(int value) { return MulDiv(value,dpi,96); }
typedef struct { PAINTSTRUCT paint; HDC target,dc; HBITMAP bitmap; HGDIOBJ previous; RECT bounds; int begin; } Paint;
static HDC beginDrawing(HWND window,UINT message,WPARAM w,Paint *p) {
  ZeroMemory(p,sizeof(*p)); p->begin=message==WM_PAINT;
  p->target=p->begin?BeginPaint(window,&p->paint):(HDC)w; GetClientRect(window,&p->bounds);
  p->dc=CreateCompatibleDC(p->target); p->bitmap=CreateCompatibleBitmap(p->target,p->bounds.right,p->bounds.bottom);
  if(!p->dc||!p->bitmap) {
    if(p->dc) DeleteDC(p->dc); if(p->bitmap) DeleteObject(p->bitmap);
    p->dc=p->target; p->bitmap=NULL;
  } else p->previous=SelectObject(p->dc,p->bitmap);
  return p->dc;
}
static void endDrawing(HWND window,Paint *p) {
  if(p->bitmap) {
    BitBlt(p->target,0,0,p->bounds.right,p->bounds.bottom,p->dc,0,0,SRCCOPY);
    SelectObject(p->dc,p->previous); DeleteObject(p->bitmap); DeleteDC(p->dc);
  }
  if(p->begin) EndPaint(window,&p->paint);
}
static void clearCover(void) {
  if(IsWindow(outer)) KillTimer(outer,COVER_TIMER_ID);
  if(transitionCover) {
    /* Paint behind the owned overlay before removing it. A child overlay would
     * clip the real window and expose a blank frame when it is destroyed. */
    RedrawWindow(outer,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_UPDATENOW);
    DestroyWindow(transitionCover); transitionCover=NULL;
  }
  if(transitionBitmap) { DeleteObject(transitionBitmap); transitionBitmap=NULL; }
  if(motionSource) { DeleteObject(motionSource); motionSource=NULL; }
}
static void printTree(HWND window,HDC dc,int x,int y) {
  HWND child; RECT bounds,parentBounds; int saved;
  if(window==transitionCover || (window!=outer && !(GetWindowLongW(window,GWL_STYLE)&WS_VISIBLE))) return;
  GetClientRect(window,&bounds); saved=SaveDC(dc);
  SetViewportOrgEx(dc,x,y,NULL);
  IntersectClipRect(dc,0,0,bounds.right,bounds.bottom);
  if(window==currentPage) {
    HRGN clip=CreateRoundRectRgn(x,y,x+bounds.right+1,y+bounds.bottom+1,px(20),px(20));
    ExtSelectClipRgn(dc,clip,RGN_AND); DeleteObject(clip);
  }
  SendMessageW(window,WM_PRINTCLIENT,(WPARAM)dc,PRF_CLIENT);
  GetWindowRect(window,&parentBounds);
  for(child=GetWindow(window,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT)) {
    RECT childBounds; int dy;
    if(child==transitionCover||!(GetWindowLongW(child,GWL_STYLE)&WS_VISIBLE)) continue;
    GetWindowRect(child,&childBounds); dy=childBounds.top-parentBounds.top;
    if(child==currentPage && useMotion) dy+=(int)((1.0-entrance())*20);
    printTree(child,dc,x+childBounds.left-parentBounds.left,y+dy);
  }
  RestoreDC(dc,saved);
}
static void coverPreviousPage(void) {
  HDC source,dc; HGDIOBJ old; HBITMAP bitmap; BITMAPINFO info; void *pixels;
  if(!IsWindow(currentPage)||!(GetWindowLongW(currentPage,GWL_STYLE)&WS_VISIBLE)) return;
  source=GetDC(currentPage); dc=CreateCompatibleDC(source);
  /* SS_BITMAP interprets a 32-bit GDI bitmap's uninitialised alpha as
   * transparency. A 24-bit DIB makes every background/vector pixel opaque. */
  ZeroMemory(&info,sizeof(info)); info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth=px(560); info.bmiHeader.biHeight=-px(440);
  info.bmiHeader.biPlanes=1; info.bmiHeader.biBitCount=24;
  bitmap=CreateDIBSection(source,&info,DIB_RGB_COLORS,&pixels,NULL,0);
  if(!dc||!bitmap) {
    if(dc) DeleteDC(dc); if(bitmap) DeleteObject(bitmap);
    ReleaseDC(currentPage,source); return;
  }
  old=SelectObject(dc,bitmap);
  /* Compose our controls explicitly: NSIS WM_PRINT can use legacy painting. */
  printTree(outer,dc,0,0);
  SelectObject(dc,old); DeleteDC(dc); ReleaseDC(currentPage,source);
  if(!transitionCover) {
    RECT bounds; GetWindowRect(outer,&bounds);
    transitionCover=CreateWindowExW(WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE,L"STATIC",NULL,WS_POPUP|SS_BITMAP,
      bounds.left,bounds.top,px(560),px(440),outer,NULL,module,NULL);
    if(transitionCover) roundRegion(transitionCover,12);
    if(transitionCover) subclass(transitionCover,coverProc);
  }
  if(!transitionCover) { DeleteObject(bitmap); return; }
  if(transitionBitmap) DeleteObject(transitionBitmap);
  transitionBitmap=bitmap;
  InvalidateRect(transitionCover,NULL,FALSE);
  ShowWindow(transitionCover,SW_SHOWNOACTIVATE);
  SetWindowPos(transitionCover,HWND_TOP,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE);
  UpdateWindow(transitionCover);
  /* A rejected navigation (for example a cancelled elevation) has no new page. */
  SetTimer(outer,COVER_TIMER_ID,300,NULL);
}
static WNDPROC previous(HWND window) { return (WNDPROC)GetPropW(window,oldProcKey); }
static LRESULT CALLBACK coverProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_PAINT||message==WM_PRINTCLIENT) {
    PAINTSTRUCT paint; RECT bounds;
    HDC target=message==WM_PAINT?BeginPaint(window,&paint):(HDC)w;
    HDC source=CreateCompatibleDC(target);
    HBITMAP bitmap=transitionBitmap?transitionBitmap:motionSource;
    if(bitmap && source) {
      HGDIOBJ old=SelectObject(source,bitmap); GetClientRect(window,&bounds);
      BitBlt(target,0,0,bounds.right,bounds.bottom,source,0,0,SRCCOPY);
      SelectObject(source,old);
    }
    if(source) DeleteDC(source);
    if(message==WM_PAINT) EndPaint(window,&paint);
    return 0;
  }
  if(message==WM_NCHITTEST) return HTTRANSPARENT;
  if(message==WM_MOUSEACTIVATE) return MA_NOACTIVATE;
  result=CallWindowProcW(original,window,message,w,l);
  if(message==WM_NCDESTROY) RemovePropW(window,oldProcKey);
  return result;
}
static void roundRegion(HWND window,int radius) {
  RECT r; GetWindowRect(window,&r);
  SetWindowRgn(window,CreateRoundRectRgn(0,0,r.right-r.left+1,r.bottom-r.top+1,px(radius*2),px(radius*2)),FALSE);
}
static void rounded(HDC dc,RECT r,COLORREF fill,COLORREF border,int radius) {
  /* Supersample the vector edge; text is still drawn at native resolution. */
  int width=r.right-r.left,height=r.bottom-r.top,diameter=px(radius*2),mode;
  HDC memory; HBITMAP bitmap; HGDIOBJ oldBitmap,oldBrush,oldPen;
  HBRUSH brush,background; HPEN pen; RECT bounds;
  if(width<=0||height<=0) return;
  if(diameter>width) diameter=width; if(diameter>height) diameter=height;
  memory=CreateCompatibleDC(dc); bitmap=CreateCompatibleBitmap(dc,width*3,height*3);
  if(!memory||!bitmap) { if(memory) DeleteDC(memory); if(bitmap) DeleteObject(bitmap); return; }
  oldBitmap=SelectObject(memory,bitmap); bounds.left=0; bounds.top=0; bounds.right=width*3; bounds.bottom=height*3;
  background=CreateSolidBrush(GetPixel(dc,r.left,r.top)); FillRect(memory,&bounds,background);
  brush=CreateSolidBrush(fill); pen=CreatePen(PS_SOLID,3,border);
  oldBrush=SelectObject(memory,brush); oldPen=SelectObject(memory,pen);
  RoundRect(memory,1,1,width*3-1,height*3-1,diameter*3,diameter*3);
  mode=SetStretchBltMode(dc,HALFTONE);
  StretchBlt(dc,r.left,r.top,width,height,memory,0,0,width*3,height*3,SRCCOPY);
  SetStretchBltMode(dc,mode); SelectObject(memory,oldPen); SelectObject(memory,oldBrush);
  SelectObject(memory,oldBitmap); DeleteObject(pen); DeleteObject(brush); DeleteObject(background);
  DeleteObject(bitmap); DeleteDC(memory);
}
static void focusOutline(HDC dc,RECT r,COLORREF color) {
  HPEN pen=CreatePen(PS_SOLID,px(2),color);
  HGDIOBJ oldPen=SelectObject(dc,pen),oldBrush=SelectObject(dc,GetStockObject(HOLLOW_BRUSH));
  RoundRect(dc,r.left,r.top,r.right,r.bottom,px(12),px(12));
  SelectObject(dc,oldBrush); SelectObject(dc,oldPen); DeleteObject(pen);
}
/* Simple code-native icons, supersampled like the established rounded controls. */
static void glyph(HDC target,int x,int y,int size,int kind,COLORREF ink,COLORREF background) {
  int extent=px(size)*3, unit=extent/24, mode;
  HDC dc=CreateCompatibleDC(target); HBITMAP bitmap=CreateCompatibleBitmap(target,extent,extent);
  HGDIOBJ oldBitmap=SelectObject(dc,bitmap),oldPen,oldBrush;
  HBRUSH fill=CreateSolidBrush(background); HPEN pen=CreatePen(PS_SOLID,unit*2,ink);
  RECT r={0,0,extent,extent}; FillRect(dc,&r,fill);
  oldPen=SelectObject(dc,pen); oldBrush=SelectObject(dc,GetStockObject(HOLLOW_BRUSH));
#define LINE(A,B,C,D) MoveToEx(dc,(A)*unit,(B)*unit,NULL); LineTo(dc,(C)*unit,(D)*unit)
  if(kind==0 || kind==1) {
    Ellipse(dc,7*unit,3*unit,15*unit,11*unit);
    Arc(dc,3*unit,12*unit,19*unit,25*unit,19*unit,18*unit,3*unit,18*unit);
    if(kind==1) { Arc(dc,12*unit,3*unit,22*unit,12*unit,18*unit,3*unit,18*unit,12*unit);
      Arc(dc,12*unit,12*unit,25*unit,25*unit,25*unit,18*unit,19*unit,13*unit); }
  } else if(kind==2) {
    LINE(2,7,2,19); LINE(2,19,22,19); LINE(22,19,22,7); LINE(22,7,12,7);
    LINE(12,7,9,4); LINE(9,4,2,4); LINE(2,4,2,7);
  } else if(kind==3) {
    LINE(12,3,12,15); LINE(7,10,12,15); LINE(12,15,17,10);
    LINE(3,16,3,21); LINE(3,21,21,21); LINE(21,21,21,16);
  } else if(kind==4) { LINE(4,12,10,18); LINE(10,18,21,6); }
  else if(kind==5) { LINE(12,3,12,14); Ellipse(dc,11*unit,18*unit,13*unit,20*unit); }
  else if(kind==6) {
    LINE(2,6,22,6); LINE(2,12,22,12); LINE(2,18,22,18);
    Rectangle(dc,7*unit,3*unit,11*unit,9*unit); Rectangle(dc,15*unit,9*unit,19*unit,15*unit);
    Rectangle(dc,5*unit,15*unit,9*unit,21*unit);
  } else if(kind==7) {
    Rectangle(dc,3*unit,3*unit,17*unit,18*unit); LINE(8,7,13,7); LINE(8,11,13,11);
    LINE(8,18,8,22); LINE(8,22,21,22); LINE(21,22,21,8);
  } else if(kind==8) {
    RoundRect(dc,2*unit,5*unit,22*unit,20*unit,3*unit,3*unit);
    LINE(2,14,22,14); Ellipse(dc,16*unit,16*unit,19*unit,18*unit);
  } else if(kind==9) {
    RoundRect(dc,2*unit,6*unit,22*unit,19*unit,7*unit,7*unit);
    LINE(5,12,11,12); LINE(8,9,8,15); Ellipse(dc,16*unit,9*unit,18*unit,11*unit);
    Ellipse(dc,18*unit,13*unit,20*unit,15*unit);
  } else if(kind==10) {
    LINE(3,3,3,21); LINE(3,21,22,21); LINE(7,17,11,12); LINE(11,12,15,15); LINE(15,15,21,6);
  } else {
    Rectangle(dc,3*unit,3*unit,18*unit,21*unit); LINE(8,16,20,4); LINE(8,16,7,20);
  }
#undef LINE
  mode=SetStretchBltMode(target,HALFTONE);
  StretchBlt(target,px(x),px(y),px(size),px(size),dc,0,0,extent,extent,SRCCOPY);
  SetStretchBltMode(target,mode);
  SelectObject(dc,oldBrush); SelectObject(dc,oldPen); SelectObject(dc,oldBitmap);
  DeleteObject(fill); DeleteObject(pen); DeleteObject(bitmap); DeleteDC(dc);
}
static void paintMotionFrame(void) {
  HDC source,dc; HGDIOBJ oldSource,old; HBITMAP bitmap;
  BITMAPINFO info; void *pixels; RECT content={px(24),px(144),px(536),px(384)};
  int offset=(int)((1.0-entrance())*20),inset=(int)((1.0-entrance())*5);
  int kind=(int)(UINT_PTR)GetPropW(currentPage,L"OGK.PageKind"),i;
  if(!motionSource||!transitionCover) return;
  dc=CreateCompatibleDC(NULL); source=CreateCompatibleDC(NULL);
  ZeroMemory(&info,sizeof(info)); info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth=px(560); info.bmiHeader.biHeight=-px(440);
  info.bmiHeader.biPlanes=1; info.bmiHeader.biBitCount=24;
  bitmap=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&pixels,NULL,0);
  if(!dc||!source||!bitmap) {
    if(dc) DeleteDC(dc); if(source) DeleteDC(source); if(bitmap) DeleteObject(bitmap); return;
  }
  oldSource=SelectObject(source,motionSource); old=SelectObject(dc,bitmap);
  BitBlt(dc,0,0,px(560),px(440),source,0,0,SRCCOPY);
  FillRect(dc,&content,canvasBrush);
  BitBlt(dc,px(24),px(144+offset),px(512),px(224),source,px(24),px(144),SRCCOPY);
  /* Only small vector badges morph. Text/control pixels are copied unchanged. */
  if(kind==1) for(i=0;i<6;i++) {
    int x=48+(i%2)*244,y=171+offset+(i/2)*66;
    RECT area={px(x),px(y),px(x+40),px(y+40)},badge=area;
    COLORREF fill=i%2?CANVAS:PALE_ORANGE,ink=i%2?MUTED:ORANGE;
    FillRect(dc,&area,surfaceBrush); InflateRect(&badge,-px(inset),-px(inset));
    rounded(dc,badge,fill,fill,8+inset*2);
    glyph(dc,x+8+inset,y+8+inset,24-inset*2,6+i,ink,fill);
  }
  if(kind==2) for(i=0;i<2;i++) {
    int x=68,y=191+offset+i*100;
    HWND radio=GetDlgItem(currentPage,i?1202:1201);
    BOOL checked=SendMessageW(radio,BM_GETCHECK,0,0)!=0;
    COLORREF fill=checked?PALE_ORANGE:RGB(255,255,255);
    RECT area={px(x),px(y),px(x+28),px(y+28)};
    HBRUSH brush=CreateSolidBrush(fill); FillRect(dc,&area,brush); DeleteObject(brush);
    glyph(dc,x+inset,y+inset,28-inset*2,i?0:1,checked?ORANGE:MUTED,fill);
  }
  if(kind==3) {
    RECT area={px(48),px(167+offset),px(78),px(197+offset)};
    FillRect(dc,&area,surfaceBrush);
    glyph(dc,48+inset,167+offset+inset,30-inset*2,2,ORANGE,RGB(255,255,255));
  }
  GdiFlush(); SelectObject(dc,old); SelectObject(source,oldSource);
  DeleteDC(dc); DeleteDC(source);
  if(transitionBitmap) DeleteObject(transitionBitmap); transitionBitmap=bitmap;
  InvalidateRect(transitionCover,NULL,FALSE);
  {
    RECT bounds; GetWindowRect(outer,&bounds);
    SetWindowPos(transitionCover,HWND_TOP,bounds.left,bounds.top,0,0,SWP_NOSIZE|SWP_NOACTIVATE);
  }
  UpdateWindow(transitionCover);
}
static void drawButton(HWND window,HDC dc) {
  RECT r,textRect; WCHAR text[1024]; LONG style=GetWindowLongW(window,GWL_STYLE);
  int kind=style&0xf, enabled=IsWindowEnabled(window), hovered=GetPropW(window,hoverKey)!=NULL;
  int primary=GetDlgCtrlID(window)==IDOK, checked=(int)SendMessageW(window,BM_GETCHECK,0,0);
  COLORREF fill=RGB(255,255,255), ink=enabled?INK:RGB(158,171,185);
  GetClientRect(window,&r); textRect=r; GetWindowTextW(window,text,1024);
  FillRect(dc,&r,GetParent(window)==outer?canvasBrush:surfaceBrush); SetBkMode(dc,TRANSPARENT); SelectObject(dc,bodyFont);
  if(GetDlgCtrlID(window)==MINIMIZE_ID||GetDlgCtrlID(window)==CLOSE_ID) {
    HPEN pen; HGDIOBJ old; int x=r.right/2,y=r.bottom/2;
    if(hovered && enabled) rounded(dc,r,GetDlgCtrlID(window)==CLOSE_ID?RGB(185,55,53):RGB(230,235,241),
      GetDlgCtrlID(window)==CLOSE_ID?RGB(185,55,53):RGB(230,235,241),6);
    pen=CreatePen(PS_SOLID,px(1),!enabled?RGB(172,183,194):(hovered&&GetDlgCtrlID(window)==CLOSE_ID?RGB(255,255,255):MUTED));
    old=SelectObject(dc,pen);
    if(GetDlgCtrlID(window)==MINIMIZE_ID) { MoveToEx(dc,x-px(5),y,NULL); LineTo(dc,x+px(5),y); }
    else { MoveToEx(dc,x-px(4),y-px(4),NULL); LineTo(dc,x+px(5),y+px(5));
      MoveToEx(dc,x-px(4),y+px(4),NULL); LineTo(dc,x+px(5),y-px(5)); }
    SelectObject(dc,old); DeleteObject(pen); return;
  }
  /* Keep native accelerator handling while showing the app's concise labels. */
  if(GetParent(window)==outer) {
    if(GetDlgCtrlID(window)==IDCANCEL) lstrcpyW(text,L"取消");
    else if(GetDlgCtrlID(window)==3) lstrcpyW(text,L"上一步");
    else if(primary && wcsstr(text,L"下一步")) lstrcpyW(text,L"下一步");
    else if(primary && wcsstr(text,L"安装")) lstrcpyW(text,L"开始安装");
    else if(primary && wcsstr(text,L"完成")) lstrcpyW(text,L"完成");
  }
  else if(GetDlgCtrlID(window)==1001 && wcsstr(text,L"浏览")) lstrcpyW(text,L"选择文件夹");
  if(kind==BS_RADIOBUTTON || kind==BS_AUTORADIOBUTTON) {
    int current=wcsstr(text,L"当前用户")!=NULL;
    RECT title={px(68),px(13),r.right-px(62),px(37)};
    RECT detail={px(68),px(43),r.right-px(62),px(63)};
    RECT mark={r.right-px(36),px(30),r.right-px(20),px(46)};
    fill=checked?PALE_ORANGE:(hovered?RGB(247,249,252):RGB(255,255,255));
    rounded(dc,r,fill,checked?ORANGE:BORDER,8);
    glyph(dc,20,25,28,current?0:1,checked?ORANGE:MUTED,fill);
    drawText(dc,current?L"仅当前用户":L"所有用户",title,16,1,ink,0,0);
    drawText(dc,current?L"无需管理员权限":L"需要管理员权限",detail,12,0,MUTED,0,0);
    if(current) {
      RECT badge={px(174),px(15),px(222),px(35)};
      rounded(dc,badge,PALE_ORANGE,PALE_ORANGE,4);
      drawText(dc,L"推荐",badge,12,0,RGB(161,57,18),1,0);
    }
    rounded(dc,mark,checked?ORANGE:RGB(255,255,255),checked?ORANGE:BORDER,8);
    if(checked) { InflateRect(&mark,-px(5),-px(5)); rounded(dc,mark,RGB(255,255,255),RGB(255,255,255),3); }
    if(GetFocus()==window && !(SendMessageW(window,WM_QUERYUISTATE,0,0)&UISF_HIDEFOCUS)) {
      RECT focus=r; InflateRect(&focus,-px(3),-px(3)); focusOutline(dc,focus,ORANGE);
    }
    return;
  }
  if(kind==BS_RADIOBUTTON || kind==BS_AUTORADIOBUTTON || kind==BS_CHECKBOX || kind==BS_AUTOCHECKBOX) {
    RECT mark={px(2),(r.bottom-px(16))/2,px(18),(r.bottom+px(16))/2};
    rounded(dc,mark,checked?ORANGE:fill,checked?ORANGE:BORDER,
      (kind==BS_RADIOBUTTON||kind==BS_AUTORADIOBUTTON)?8:4);
    if(checked) {
      if(kind==BS_RADIOBUTTON||kind==BS_AUTORADIOBUTTON) {
        RECT dot=mark; InflateRect(&dot,-px(5),-px(5)); rounded(dc,dot,RGB(255,255,255),RGB(255,255,255),3);
      } else {
        HPEN pen=CreatePen(PS_SOLID,px(2),RGB(255,255,255)); HGDIOBJ old=SelectObject(dc,pen);
        MoveToEx(dc,mark.left+px(4),mark.top+px(8),NULL);
        LineTo(dc,mark.left+px(7),mark.top+px(11)); LineTo(dc,mark.left+px(12),mark.top+px(5));
        SelectObject(dc,old); DeleteObject(pen);
      }
    }
    textRect.left=px(28);
  } else {
    if(primary && enabled) { fill=hovered?RGB(190,61,18):ORANGE; ink=RGB(255,255,255); }
    else if(!enabled) fill=RGB(241,244,248);
    else if(hovered) fill=RGB(246,248,251);
    if(SendMessageW(window,BM_GETSTATE,0,0)&BST_PUSHED) fill=primary?RGB(169,51,14):RGB(233,237,242);
    rounded(dc,r,fill,primary&&enabled?fill:BORDER,8);
    InflateRect(&textRect,-px(6),0);
  }
  drawText(dc,text,textRect,14,0,ink,kind==BS_PUSHBUTTON||kind==BS_DEFPUSHBUTTON||kind==BS_OWNERDRAW,0);
  if(GetFocus()==window && !(SendMessageW(window,WM_QUERYUISTATE,0,0)&UISF_HIDEFOCUS)) {
    RECT focus=r; InflateRect(&focus,-px(3),-px(3));
    focusOutline(dc,focus,primary?RGB(255,255,255):ORANGE);
  }
}
static LRESULT CALLBACK buttonProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  if(message==BM_SETSTYLE && (GetWindowLongW(window,GWL_STYLE)&0xf)==BS_OWNERDRAW)
    w=(w&~0xf)|BS_OWNERDRAW;
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_PAINT || message==WM_PRINTCLIENT) {
    Paint paint; HDC dc=beginDrawing(window,message,w,&paint);
    drawButton(window,dc); endDrawing(window,&paint); return 0;
  }
  if(message==WM_MOUSEMOVE) {
    TRACKMOUSEEVENT track={sizeof(track),TME_LEAVE,window,0}; TrackMouseEvent(&track);
    if(!GetPropW(window,hoverKey)) { SetPropW(window,hoverKey,(HANDLE)1); InvalidateRect(window,NULL,FALSE); }
  } else if(message==WM_MOUSELEAVE) { RemovePropW(window,hoverKey); InvalidateRect(window,NULL,FALSE); }
  result=CallWindowProcW(original,window,message,w,l);
  if(message==WM_SETFOCUS||message==WM_KILLFOCUS||message==WM_ENABLE||message==BM_SETCHECK||
    message==WM_SETTEXT||message==WM_LBUTTONDOWN||message==WM_LBUTTONUP||message==WM_KEYDOWN||message==WM_KEYUP)
    InvalidateRect(window,NULL,FALSE);
  if(message==WM_NCDESTROY) { RemovePropW(window,oldProcKey); RemovePropW(window,hoverKey); }
  return result;
}
static void drawProgress(HWND window,HDC dc) {
  RECT r,fill; int low=(int)SendMessageW(window,PBM_GETRANGE,TRUE,0);
  int high=(int)SendMessageW(window,PBM_GETRANGE,FALSE,0), value=(int)SendMessageW(window,PBM_GETPOS,0,0);
  COLORREF color=(COLORREF)(UINT_PTR)GetPropW(window,barColorKey);
  GetClientRect(window,&r); FillRect(dc,&r,surfaceBrush);
  rounded(dc,r,RGB(230,235,241),RGB(230,235,241),6);
  if(high>low && value>low) {
    fill=r; fill.right=MulDiv(r.right,(value>high?high:value)-low,high-low);
    rounded(dc,fill,color?color:ORANGE,color?color:ORANGE,6);
  }
}
static LRESULT CALLBACK progressProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_PAINT||message==WM_PRINTCLIENT) {
    Paint paint; HDC dc=beginDrawing(window,message,w,&paint);
    drawProgress(window,dc); endDrawing(window,&paint); return 0;
  }
  if(message==PBM_SETBARCOLOR) SetPropW(window,barColorKey,(HANDLE)(UINT_PTR)l);
  result=CallWindowProcW(original,window,message,w,l);
  if((message>=WM_USER+1 && message<=WM_USER+6)||message==PBM_SETBARCOLOR||message==WM_USER+16)
    InvalidateRect(window,NULL,FALSE);
  if(message==WM_NCDESTROY) { RemovePropW(window,oldProcKey); RemovePropW(window,barColorKey); }
  return result;
}
typedef struct { UINT mask; int item,subItem; UINT state,stateMask; WCHAR *text; int textSize,image; LPARAM data; } LogItem;
static LRESULT CALLBACK logProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_PAINT||message==WM_PRINTCLIENT) {
    Paint paint; RECT r,line; WCHAR value[2048]; LogItem item;
    HDC dc=beginDrawing(window,message,w,&paint);
    int count=(int)CallWindowProcW(original,window,0x1004,0,0);
    int top=(int)CallWindowProcW(original,window,0x1027,0,0),index;
    int offset=GetScrollPos(window,SB_HORZ);
    int width=(int)CallWindowProcW(original,window,0x101d,0,0); /* LVM_GETCOLUMNWIDTH */
    GetClientRect(window,&r); FillRect(dc,&r,surfaceBrush);
    ZeroMemory(&item,sizeof(item)); item.text=value; item.textSize=2048;
    for(index=top;index<count && (index-top)*px(18)<r.bottom;index++) {
      value[0]=0; item.subItem=0;
      CallWindowProcW(original,window,0x1073,index,(LPARAM)&item); /* LVM_GETITEMTEXTW */
      line=r; line.top=(index-top)*px(18); line.bottom=line.top+px(18);
      line.left=px(2)-offset; line.right=(width>r.right?width:r.right)-offset;
      drawText(dc,value,line,12,0,MUTED,0,0);
    }
    endDrawing(window,&paint); return 0;
  }
  result=CallWindowProcW(original,window,message,w,l);
  if(message==0x104d||message==0x1074||message==0x1008||message==0x1009||message==0x1013||
     message==WM_VSCROLL||message==WM_HSCROLL||message==WM_MOUSEWHEEL||message==WM_KEYDOWN)
    InvalidateRect(window,NULL,FALSE);
  if(message==WM_NCDESTROY) RemovePropW(window,oldProcKey);
  return result;
}
static void subclass(HWND window,WNDPROC procedure) {
  if(!GetPropW(window,oldProcKey)) {
    SetPropW(window,oldProcKey,(HANDLE)GetWindowLongW(window,GWL_WNDPROC));
    SetWindowLongW(window,GWL_WNDPROC,(LONG)procedure);
  }
}
static LRESULT CALLBACK textProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_PAINT||message==WM_PRINTCLIENT) {
    Paint paint; RECT r; WCHAR value[2048]; int id=GetDlgCtrlID(window),size=14,bold=0;
    COLORREF ink=INK; HDC dc=beginDrawing(window,message,w,&paint);
    GetClientRect(window,&r); GetWindowTextW(window,value,2048);
    FillRect(dc,&r,GetParent(window)==outer?canvasBrush:surfaceBrush);
    if(id==1037) { size=24; bold=1; }
    else if(id==1038) { size=13; ink=MUTED; }
    else if(id==1256||id==1023||id==1024||id==WELCOME_NOTE||id==1006) { size=12; ink=MUTED; }
    else if(id==FINISH_TITLE||id==PROGRESS_NOTE) { size=18; bold=1; }
    if(id>=0x7405 && id<=0x740a) {
      WCHAR *second=wcsstr(value,L"\r\n"); RECT detail=r;
      if(second) { *second=0; second+=2; }
      r.bottom=r.top+px(24); detail.top+=px(28); detail.bottom=detail.top+px(20);
      drawText(dc,value,r,14,1,INK,0,0);
      if(second) drawText(dc,second,detail,12,0,MUTED,0,0);
    } else drawText(dc,value,r,size,bold,ink,0,id==1006);
    endDrawing(window,&paint); return 0;
  }
  result=CallWindowProcW(original,window,message,w,l);
  if(message==WM_SETTEXT) {
    InvalidateRect(window,NULL,FALSE);
    if(GetDlgCtrlID(window)==PROGRESS_NOTE) InvalidateRect(GetParent(window),NULL,FALSE);
  }
  if(message==WM_NCDESTROY) RemovePropW(window,oldProcKey);
  return result;
}
static LRESULT CALLBACK editProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  result=CallWindowProcW(original,window,message,w,l);
  if(message==WM_SETFOCUS||message==WM_KILLFOCUS)
    InvalidateRect(GetParent(window),NULL,FALSE);
  if(message==WM_NCDESTROY) RemovePropW(window,oldProcKey);
  return result;
}
static LRESULT CALLBACK pageProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window);
  if(message==WM_DRAWITEM && ((DRAWITEMSTRUCT*)l)->CtlType==ODT_BUTTON) {
    DRAWITEMSTRUCT *item=(DRAWITEMSTRUCT*)l; Paint paint;
    HDC dc=beginDrawing(item->hwndItem,WM_PRINTCLIENT,(WPARAM)item->hDC,&paint);
    drawButton(item->hwndItem,dc); endDrawing(item->hwndItem,&paint); return TRUE;
  }
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_PAINT||message==WM_PRINTCLIENT) {
    Paint paint; RECT r; int kind=(int)(UINT_PTR)GetPropW(window,L"OGK.PageKind");
    HDC dc=beginDrawing(window,message,w,&paint);
    GetClientRect(window,&r); FillRect(dc,&r,surfaceBrush);
    if(kind==1) {
      int i,inset=(int)((1.0-entrance())*5);
      for(i=0;i<6;i++) {
        int x=24+(i%2)*244,y=27+(i/2)*66;
        RECT badge={px(x+inset),px(y+inset),px(x+40-inset),px(y+40-inset)};
        COLORREF fill=i%2?CANVAS:PALE_ORANGE,ink=i%2?MUTED:ORANGE;
        rounded(dc,badge,fill,fill,8+inset*2);
        glyph(dc,x+8+inset,y+8+inset,24-inset*2,6+i,ink,fill);
      }
    } else if(kind==3) {
      RECT input={px(24),px(82),px(384),px(118)};
      glyph(dc,24,23,30,2,ORANGE,RGB(255,255,255));
      rounded(dc,input,RGB(255,255,255),GetFocus()==GetDlgItem(window,1019)?ORANGE:BORDER,8);
    }
    else if(kind==4||kind==5) {
      WCHAR value[256]; int failed=0; COLORREF accent=ORANGE,fill=PALE_ORANGE;
      RECT badge={px(24),px(24),px(76),px(76)};
      if(kind==4) { GetWindowTextW(GetDlgItem(outer,1037),value,256); failed=wcsstr(value,L"未完成")!=NULL; }
      if(failed) { accent=RGB(183,68,53); fill=RGB(253,239,236); }
      else if(kind==5) { accent=SUCCESS; fill=RGB(237,248,241); }
      { int inset=(int)((1.0-entrance())*5);
        InflateRect(&badge,-px(inset),-px(inset));
        rounded(dc,badge,fill,fill,10+inset*2);
        glyph(dc,36+inset,36+inset,28-inset*2,failed?5:(kind==5?4:3),accent,fill);
      }
    }
    endDrawing(window,&paint); return 0;
  }
  if(message==WM_SHOWWINDOW && w) PostMessageW(outer,PAGE_READY,(WPARAM)window,0);
  if(message==WM_CTLCOLORSTATIC||message==WM_CTLCOLORBTN||message==WM_CTLCOLOREDIT||message==WM_CTLCOLORDLG) {
    SetTextColor((HDC)w,INK); SetBkColor((HDC)w,RGB(255,255,255)); return (LRESULT)surfaceBrush;
  }
  if(message==WM_NCDESTROY) { LRESULT result=CallWindowProcW(original,window,message,w,l); RemovePropW(window,oldProcKey); return result; }
  return CallWindowProcW(original,window,message,w,l);
}
static BOOL CALLBACK styleControl(HWND window,LPARAM ignored) {
  WCHAR cls[64]; int id=GetDlgCtrlID(window); LONG style;
  GetClassNameW(window,cls,64);
  SendMessageW(window,WM_SETFONT,(WPARAM)(id==1037?titleFont:(id==1256||id==1028?smallFont:bodyFont)),FALSE);
  if(!lstrcmpiW(cls,L"Button")) {
    style=GetWindowLongW(window,GWL_STYLE)&0xf;
    if(style==BS_PUSHBUTTON||style==BS_DEFPUSHBUTTON)
      SetWindowLongW(window,GWL_STYLE,(GetWindowLongW(window,GWL_STYLE)&~0xf)|BS_OWNERDRAW);
    if(style!=BS_GROUPBOX) subclass(window,buttonProc);
  } else if(!lstrcmpiW(cls,L"msctls_progress32")) {
    subclass(window,progressProc);
    SetWindowLongW(window,GWL_STYLE,GetWindowLongW(window,GWL_STYLE)&~WS_BORDER);
    SetWindowLongW(window,GWL_EXSTYLE,GetWindowLongW(window,GWL_EXSTYLE)&~WS_EX_CLIENTEDGE);
    SetWindowPos(window,NULL,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED);
  } else if(!lstrcmpiW(cls,L"SysListView32")) { subclass(window,logProc); }
  else if(!lstrcmpiW(cls,L"Edit")) {
    SetWindowLongW(window,GWL_STYLE,GetWindowLongW(window,GWL_STYLE)&~WS_BORDER);
    SetWindowLongW(window,GWL_EXSTYLE,GetWindowLongW(window,GWL_EXSTYLE)&~WS_EX_CLIENTEDGE);
    SetWindowPos(window,NULL,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED);
    subclass(window,editProc);
  }
  else if(!lstrcmpiW(cls,L"Static") && ((GetWindowLongW(window,GWL_STYLE)&0x1f)<=2||
    (GetWindowLongW(window,GWL_STYLE)&0x1f)==SS_LEFTNOWORDWRAP) &&
    id!=1034&&id!=1028&&id!=1018) subclass(window,textProc);
  return TRUE;
}
static void place(HWND window,int x,int y,int width,int height) {
  SetWindowPos(window,NULL,px(x),px(y),px(width),px(height),SWP_NOZORDER|SWP_NOREDRAW);
}
static BOOL CALLBACK layoutControl(HWND window,LPARAM ignored) {
  WCHAR value[1024],cls[64]; int id=GetDlgCtrlID(window),kind=(int)(UINT_PTR)GetPropW(GetParent(window),L"OGK.PageKind");
  GetWindowTextW(window,value,1024); GetClassNameW(window,cls,64);
  if(id==WELCOME_NOTE) place(window,24,174,464,22);
  else if(id>=0x7405 && id<=0x740a) {
    int item=id-0x7405; place(window,76+(item%2)*244,22+(item/2)*66,168,52);
  }
  else if(id==FINISH_TITLE) place(window,92,32,396,36);
  else if(kind==2 && !lstrcmpiW(cls,L"Button")) {
    if(wcsstr(value,L"所有用户")) place(window,24,22,464,78);
    else if(wcsstr(value,L"当前用户")) place(window,24,122,464,78);
  } else if(kind==2 && !lstrcmpiW(cls,L"Static")) ShowWindow(window,SW_HIDE);
  else if(!lstrcmpW(value,L"启动 OGKToolBox")) place(window,24,142,464,34);
  return TRUE;
}
static void skinPage(HWND page) {
  HWND edit,browse,description,child; RECT r; int kind=1;
  if(!page||!IsWindow(page)) return;
  if(GetPropW(page,L"OGK.Skinned")) return;
  SetPropW(page,L"OGK.Skinned",(HANDLE)1); currentPage=page;
  if(GetDlgItem(page,1019)) kind=3;
  else if(GetDlgItem(page,1004)) kind=4;
  else if(GetDlgItem(page,FINISH_TITLE)) kind=5;
  else {
    for(child=GetWindow(page,GW_CHILD);child;child=GetWindow(child,GW_HWNDNEXT))
      if((GetWindowLongW(child,GWL_STYLE)&0xf)==BS_AUTORADIOBUTTON) kind=2;
  }
  SetPropW(page,L"OGK.PageKind",(HANDLE)(UINT_PTR)kind);
  SetWindowLongW(page,GWL_STYLE,GetWindowLongW(page,GWL_STYLE)|WS_CLIPCHILDREN);
  place(page,24,144,512,224);
  subclass(page,pageProc); roundRegion(page,10); EnumChildWindows(page,styleControl,0);
  EnumChildWindows(page,layoutControl,0);
  if(GetDlgItem(page,1004)) {
    HWND log=GetDlgItem(page,1016);
    place(GetDlgItem(page,1004),24,86,464,8);
    place(GetDlgItem(page,PROGRESS_NOTE),92,32,396,36);
    place(GetDlgItem(page,1006),24,104,464,22);
    place(log,24,136,464,80);
    SetWindowLongW(log,GWL_STYLE,GetWindowLongW(log,GWL_STYLE)&~WS_BORDER);
    SetWindowLongW(log,GWL_EXSTYLE,GetWindowLongW(log,GWL_EXSTYLE)&~WS_EX_CLIENTEDGE);
    SetWindowPos(log,NULL,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED);
    SendMessageW(log,0x1036,0x10000,0x10000); /* LVS_EX_DOUBLEBUFFER */
    SendMessageW(log,0x1024,0,MUTED); /* LVM_SETTEXTCOLOR */
    SendMessageW(log,0x1001,0,RGB(255,255,255)); /* LVM_SETBKCOLOR */
    SendMessageW(log,WM_SETFONT,(WPARAM)smallFont,FALSE);
    SendMessageW(log,0x101e,0,px(462)); /* LVM_SETCOLUMNWIDTH */
    ShowWindow(log,SW_SHOW);
  }
  edit=GetDlgItem(page,1019);
  if(edit) {
    /* Reflow the standard directory controls without changing their behavior. */
    GetClientRect(page,&r); browse=GetDlgItem(page,1001); description=GetDlgItem(page,1006);
    SetWindowTextW(description,L"安装文件夹");
    SetWindowTextW(GetDlgItem(outer,1037),L"选择安装位置");
    SetWindowTextW(GetDlgItem(outer,1038),L"默认位置即可使用");
    place(description,70,25,418,26);
    ShowWindow(GetDlgItem(page,1020),SW_HIDE);
    place(edit,32,87,344,26);
    SendMessageW(edit,WM_SETFONT,(WPARAM)bodyFont,FALSE);
    SendMessageW(edit,0xd3,3,0); /* Parent supplies the padding and border. */
    SendMessageW(edit,0xb1,0,0); SendMessageW(edit,0xb7,0,0); /* Show the start of a long path. */
    place(browse,392,82,96,36);
    place(GetDlgItem(page,1023),24,146,210,28);
    place(GetDlgItem(page,1024),274,146,214,28);
  }
  RedrawWindow(page,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN);
}
static LRESULT CALLBACK outerProc(HWND window,UINT message,WPARAM w,LPARAM l) {
  WNDPROC original=previous(window); LRESULT result;
  /* MUI LockWindow uses WM_SETREDRAW and removes WS_VISIBLE. With an opaque
   * overlay, let the real window keep drawing without hiding its owned cover. */
  if(message==WM_SETREDRAW && !w && transitionCover) return 0;
  if(message==WM_COMMAND && (LOWORD(w)==IDOK||LOWORD(w)==3) && HIWORD(w)==BN_CLICKED) {
    KillTimer(window,MOTION_TIMER_ID);
    if(motionSource) { DeleteObject(motionSource); motionSource=NULL; }
    coverPreviousPage();
  }
  if(message==NSIS_PAGE_NEXT && (w==1||w==(WPARAM)-1)) {
    KillTimer(window,MOTION_TIMER_ID);
    if(motionSource) { DeleteObject(motionSource); motionSource=NULL; }
    coverPreviousPage();
  }
  if(message==PAGE_READY && (HWND)w==currentPage) {
    RedrawWindow(currentPage,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_UPDATENOW);
    if(useMotion) {
      composingFinal=TRUE;
      coverPreviousPage();
      composingFinal=FALSE;
      if(motionSource) DeleteObject(motionSource);
      motionSource=transitionBitmap; transitionBitmap=NULL;
      motionStart=GetTickCount(); paintMotionFrame();
      RedrawWindow(window,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_UPDATENOW);
      SetTimer(window,MOTION_TIMER_ID,10,NULL);
    } else clearCover();
    return 0;
  }
  if(message==WM_NCCALCSIZE) return 0;
  if(message==WM_DRAWITEM && ((DRAWITEMSTRUCT*)l)->CtlType==ODT_BUTTON) {
    DRAWITEMSTRUCT *item=(DRAWITEMSTRUCT*)l; Paint paint;
    HDC dc=beginDrawing(item->hwndItem,WM_PRINTCLIENT,(WPARAM)item->hDC,&paint);
    drawButton(item->hwndItem,dc); endDrawing(item->hwndItem,&paint); return TRUE;
  }
  if(message==WM_NCPAINT) return 0;
  if(message==WM_NCACTIVATE) return TRUE;
  if(message==WM_NCHITTEST) {
    POINT point={(short)LOWORD(l),(short)HIWORD(l)}; RECT r;
    ScreenToClient(window,&point); GetClientRect(window,&r);
    return point.y>=0 && point.y<px(44) && point.x<r.right-px(92)?HTCAPTION:HTCLIENT;
  }
  if(message==WM_NCLBUTTONDBLCLK) return 0;
  if(message==WM_TIMER && w==MOTION_TIMER_ID) {
    double progress=entrance();
    if(IsWindow(currentPage)) {
      RECT content={px(24),px(144),px(536),px(376)};
      /* Move a fully rendered page image. Native child rectangles stay stable. */
      paintMotionFrame();
    }
    if(progress>=1.0 || !IsWindow(currentPage)) {
      KillTimer(window,MOTION_TIMER_ID); clearCover();
      RedrawWindow(window,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_UPDATENOW);
    }
    return 0;
  }
  if(message==WM_TIMER && w==COVER_TIMER_ID) {
    clearCover(); RedrawWindow(window,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN);
    return 0;
  }
  if(message==WM_COMMAND && LOWORD(w)==MINIMIZE_ID) { ShowWindow(window,SW_MINIMIZE); return 0; }
  if(message==WM_COMMAND && LOWORD(w)==CLOSE_ID) {
    if(IsWindowEnabled(GetDlgItem(window,CLOSE_ID))) SendMessageW(window,WM_CLOSE,0,0);
    return 0;
  }
  if(message==WM_PAINT||message==WM_PRINTCLIENT) {
    Paint paint; RECT r,brand; HICON icon; HPEN pen; HGDIOBJ old;
    HDC dc=beginDrawing(window,message,w,&paint);
    GetClientRect(window,&r); FillRect(dc,&r,canvasBrush);
    rounded(dc,r,CANVAS,RGB(217,224,232),12);
    icon=brandIcon;
    if(icon) DrawIconEx(dc,px(20),px(12),icon,px(20),px(20),0,NULL,DI_NORMAL);
    brand.left=px(46); brand.top=px(11); brand.right=px(210); brand.bottom=px(34);
    drawText(dc,L"OGKToolBox",brand,14,1,INK,0,0);
    brand.left=px(180); brand.right=px(300);
    drawText(dc,L"安装向导",brand,12,0,MUTED,0,0);
    pen=CreatePen(PS_SOLID,1,RGB(230,235,241)); old=SelectObject(dc,pen);
    MoveToEx(dc,px(20),px(44),NULL); LineTo(dc,r.right-px(20),px(44));
    SelectObject(dc,old); DeleteObject(pen);
    endDrawing(window,&paint); return 0;
  }
  if(message==WM_TIMER && w==TIMER_ID) {
    HWND page=currentPage;
    if(page && IsWindow(page)) {
      HWND bar=GetDlgItem(page,1004);
      BOOL replacing=bar&&IsWindowVisible(bar)&&!IsWindowEnabled(GetDlgItem(window,IDCANCEL));
      if(bar && IsWindowVisible(bar)) {
        if(IsWindowVisible(GetDlgItem(window,IDOK))) ShowWindow(GetDlgItem(window,IDOK),SW_HIDE);
        if(IsWindowVisible(GetDlgItem(window,3))) ShowWindow(GetDlgItem(window,3),SW_HIDE);
      }
      if(IsWindowEnabled(GetDlgItem(window,CLOSE_ID))!=!replacing) EnableWindow(GetDlgItem(window,CLOSE_ID),!replacing);
      if(!replacing && !bar && !IsWindowEnabled(GetDlgItem(window,IDCANCEL))) EnableWindow(GetDlgItem(window,IDCANCEL),TRUE);
    }
    return 0;
  }
  if(message==WM_ERASEBKGND) return 1;
  if(message==WM_CTLCOLORSTATIC||message==WM_CTLCOLORDLG) {
    SetTextColor((HDC)w,GetDlgCtrlID((HWND)l)==1037?INK:MUTED); SetBkColor((HDC)w,CANVAS);
    return (LRESULT)canvasBrush;
  }
  result=CallWindowProcW(original,window,message,w,l);
  if(message==WM_SIZE && w!=SIZE_MINIMIZED)
    RedrawWindow(window,NULL,NULL,RDW_INVALIDATE|RDW_ALLCHILDREN);
  if(message==WM_NCDESTROY) { KillTimer(window,TIMER_ID); KillTimer(window,MOTION_TIMER_ID); RemovePropW(window,oldProcKey); }
  return result;
}
static UINT_PTR __cdecl pluginCallback(int event) {
  if(event==1) {
    clearCover();
    if(IsWindow(outer)) KillTimer(outer,TIMER_ID);
    DeleteObject(bodyFont); DeleteObject(titleFont); DeleteObject(smallFont);
    DeleteObject(canvasBrush); DeleteObject(surfaceBrush);
    if(fontFamily) gDeleteFamily(fontFamily);
    if(gdiToken) gShutdown(gdiToken);
    if(gdiPlus) FreeLibrary(gdiPlus);
  }
  return 0;
}
__declspec(dllexport) void __cdecl Init(HWND parent,int stringSize,WCHAR *variables,Stack **stack,Extra *extra) {
  HDC dc; RECT r; typedef HRESULT (WINAPI *DwmSet)(HWND,DWORD,LPCVOID,DWORD);
  HMODULE dwm; DwmSet setCorner; int corner=2;
  if(outer) return;
  outer=parent; dc=GetDC(parent); dpi=GetDeviceCaps(dc,LOGPIXELSY); ReleaseDC(parent,dc);
  SystemParametersInfoW(0x1042,0,&useMotion,0); /* SPI_GETCLIENTAREAANIMATION */
  GetWindowRect(parent,&r);
  SetWindowLongW(parent,GWL_STYLE,(GetWindowLongW(parent,GWL_STYLE)&
    ~(WS_CAPTION|WS_THICKFRAME|WS_BORDER|WS_DLGFRAME|WS_MAXIMIZEBOX))|WS_POPUP|WS_CLIPCHILDREN);
  SetWindowPos(parent,NULL,r.left+(r.right-r.left-px(560))/2,r.top+(r.bottom-r.top-px(440))/2,
    px(560),px(440),SWP_NOZORDER|SWP_FRAMECHANGED);
  bodyFont=CreateFontW(-px(14),0,0,0,FW_NORMAL,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Microsoft YaHei UI");
  titleFont=CreateFontW(-px(22),0,0,0,FW_SEMIBOLD,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Microsoft YaHei UI");
  smallFont=CreateFontW(-px(12),0,0,0,FW_NORMAL,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Microsoft YaHei UI");
  canvasBrush=CreateSolidBrush(CANVAS); surfaceBrush=CreateSolidBrush(RGB(255,255,255));
  initText();
  brandIcon=(HICON)SendMessageW(parent,WM_GETICON,ICON_SMALL,0);
  if(!brandIcon) brandIcon=(HICON)SendMessageW(parent,WM_GETICON,ICON_BIG,0);
  if(!brandIcon) brandIcon=(HICON)SendMessageW(GetDlgItem(parent,1039),STM_GETIMAGE,IMAGE_ICON,0);
  extra->registerCallback(module,pluginCallback);
  subclass(parent,outerProc); EnumChildWindows(parent,styleControl,0);
  GetClientRect(parent,&r);
  place(GetDlgItem(parent,IDCANCEL),440,388,96,36);
  place(GetDlgItem(parent,IDOK),336,388,96,36);
  place(GetDlgItem(parent,3),232,388,96,36);
  place(GetDlgItem(parent,1256),24,398,150,22);
  place(GetDlgItem(parent,1037),24,66,512,36);
  place(GetDlgItem(parent,1038),24,108,512,22);
  ShowWindow(GetDlgItem(parent,1028),SW_HIDE);
  ShowWindow(GetDlgItem(parent,1034),SW_HIDE); ShowWindow(GetDlgItem(parent,1039),SW_HIDE);
  {
    HWND minimize=CreateWindowExW(0,L"BUTTON",L"最小化",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_PUSHBUTTON,
      px(472),px(6),px(32),px(32),parent,(HMENU)MINIMIZE_ID,module,NULL);
    HWND close=CreateWindowExW(0,L"BUTTON",L"关闭",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_PUSHBUTTON,
      px(512),px(6),px(32),px(32),parent,(HMENU)CLOSE_ID,module,NULL);
    subclass(minimize,buttonProc); subclass(close,buttonProc);
  }
  /* Prefer native Windows 11 rounding; the region also rounds older Windows. */
  dwm=LoadLibraryW(L"dwmapi.dll"); setCorner=dwm?(DwmSet)GetProcAddress(dwm,"DwmSetWindowAttribute"):NULL;
  if(setCorner) setCorner(parent,33,&corner,sizeof(corner));
  if(dwm) FreeLibrary(dwm);
  roundRegion(parent,12);
  ShowWindow(GetDlgItem(parent,1035),SW_HIDE); ShowWindow(GetDlgItem(parent,1036),SW_HIDE);
  ShowWindow(GetDlgItem(parent,1044),SW_HIDE); ShowWindow(GetDlgItem(parent,1045),SW_HIDE);
  SetTimer(parent,TIMER_ID,80,NULL); InvalidateRect(parent,NULL,FALSE);
}
__declspec(dllexport) void __cdecl Page(HWND parent,int stringSize,WCHAR *variables,Stack **stack,Extra *extra) {
  Stack *entry=*stack; HWND page;
  if(!entry) return;
  page=(HWND)(UINT_PTR)wcstoul(entry->text,NULL,0); *stack=entry->next; GlobalFree(entry);
  currentPage=page; skinPage(page);
}
BOOL WINAPI DllMain(HINSTANCE instance,DWORD reason,LPVOID reserved) {
  if(reason==DLL_PROCESS_ATTACH) module=instance;
  return TRUE;
}
