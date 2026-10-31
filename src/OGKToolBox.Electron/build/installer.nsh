; Shared first-install/update presentation. NSIS owns file replacement and elevation.
!ifndef BUILD_UNINSTALLER
  !include WinMessages.nsh
  !include nsDialogs.nsh
  !addplugindir /x86-unicode "${__FILEDIR__}\installer-ui"
  !define MUI_BGCOLOR "F7F9FC"
  !define MUI_TEXTCOLOR "263244"
  !define MUI_INSTFILESPAGE_COLORS "263244 FFFFFF"
  !define MUI_INSTFILESPAGE_PROGRESSBAR colored
  !define MUI_CUSTOMFUNCTION_GUIINIT OgkInstallerGuiInit
  Var ogkUpdateMode
  Var ogkUpdateNote
  Var ogkPage
  Var ogkLaunchCheckbox
  !define OGK_INSTALLER_UI_DIR "${__FILEDIR__}\installer-ui"

  !macro OgkMoveControl HANDLE X Y WIDTH HEIGHT
    System::Alloc 16
    Pop $R9
    System::Call '*$R9(i ${X}, i ${Y}, i ${WIDTH}, i ${HEIGHT})'
    System::Call 'user32::MapDialogRect(p $HWNDPARENT, p $R9)'
    System::Call '*$R9(i .r5, i .r6, i .r7, i .r8)'
    System::Call 'user32::MoveWindow(p ${HANDLE}, i r5, i r6, i r7, i r8, i 1)'
    System::Free $R9
  !macroend

  ; Preserve the original command-line test for initialization; shared NSIS helpers
  ; then treat a registered installation as an update, even when opened manually.
  !macro customWelcomePage
    !define ogkCommandLineUpdated `${isUpdated}`
    !undef isUpdated
    !define isUpdated '$ogkUpdateMode == "1"'
    Page custom OgkWelcomeShow
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW OgkModeShow
    !include "${OGK_INSTALLER_UI_DIR}\directory-page.nsh"
  !macroend

  !macro preInit
    StrCpy $ogkUpdateMode "0"
    ${If} ${ogkCommandLineUpdated}
      StrCpy $ogkUpdateMode "1"
    ${EndIf}
  !macroend
  !macro customInit
    ${If} $hasPerUserInstallation == "1"
    ${OrIf} $hasPerMachineInstallation == "1"
      StrCpy $ogkUpdateMode "1"
    ${EndIf}
  !macroend

  !macro customInstallMode
    ${If} ${isUpdated}
      ${If} $hasPerMachineInstallation == "1"
      ${AndIf} $hasPerUserInstallation == "0"
        StrCpy $isForceMachineInstall "1"
      ${Else}
        StrCpy $isForceCurrentInstall "1"
      ${EndIf}
    ${EndIf}
  !macroend

  !macro customPageAfterChangeDir
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW OgkProgressShow
    !define MUI_PAGE_CUSTOMFUNCTION_LEAVE OgkProgressLeave
    !define MUI_INSTFILESPAGE_ABORTHEADER_TEXT "安装未完成"
    !define MUI_INSTFILESPAGE_ABORTHEADER_SUBTEXT "请关闭此窗口后重新运行安装包。"
  !macroend

  !macro customHeader
    !include "${OGK_INSTALLER_UI_DIR}\install-details.nsh"
    Caption "OGKToolBox · 安装"
    BrandingText "版本 ${VERSION}"
    Function OgkInstallerGuiInit
      SetAutoClose true
      !insertmacro OgkMoveControl $mui.Header.Text 15 8 265 20
      !insertmacro OgkMoveControl $mui.Header.SubText 15 28 265 12
      OGKInstallerUi::Init /NOUNLOAD
    FunctionEnd
    Function OgkWelcomeShow
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "安装 OGKToolBox" "首次安装"
      nsDialogs::Create 1018
      Pop $ogkPage
      ${NSD_CreateLabel} 0 0 1 1 "Segatools 编辑$\r$\n可视化配置启动参数"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x7405)'
      ${NSD_CreateLabel} 0 0 1 1 "资源浏览$\r$\n乐曲、卡片与人物"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x7406)'
      ${NSD_CreateLabel} 0 0 1 1 "一键配置 HDD$\r$\n快速完成环境设置"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x7407)'
      ${NSD_CreateLabel} 0 0 1 1 "多种控制器$\r$\n连接、校准与状态"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x7408)'
      ${NSD_CreateLabel} 0 0 1 1 "游玩数据$\r$\n查看成绩与 Rating"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x7409)'
      ${NSD_CreateLabel} 0 0 1 1 "存档修改$\r$\n查看与编辑存档"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x740a)'
      OGKInstallerUi::Page /NOUNLOAD $ogkPage
      nsDialogs::Show
    FunctionEnd
    Function OgkModeShow
      !insertmacro MUI_HEADER_TEXT "谁可以使用" "选择安装方式"
      SendMessage $MultiUser.InstallModePage.AllUsers ${WM_SETTEXT} 0 "STR:所有用户（需要管理员权限）"
      SendMessage $MultiUser.InstallModePage.CurrentUser ${WM_SETTEXT} 0 "STR:仅当前用户（推荐）"
      !insertmacro OgkMoveControl $MultiUser.InstallModePage.Text 12 12 276 24
      !insertmacro OgkMoveControl $MultiUser.InstallModePage.AllUsers 12 44 276 24
      !insertmacro OgkMoveControl $MultiUser.InstallModePage.CurrentUser 12 76 276 24
      !insertmacro OgkMoveControl $RadioButtonLabel1 12 108 276 26
      OGKInstallerUi::Page /NOUNLOAD $MultiUser.InstallModePage
    FunctionEnd
    Function OgkProgressShow
      SetDetailsView show
      SetDetailsPrint both
      ${If} ${isUpdated}
        !insertmacro MUI_HEADER_TEXT "正在安装更新" "自动更新"
        StrCpy $1 "完成后自动打开 OGKToolBox"
      ${Else}
        !insertmacro MUI_HEADER_TEXT "正在安装" "请稍候"
        StrCpy $1 "正在安装组件"
      ${EndIf}
      SetCtlColors $mui.InstFilesPage.Text 657386 FFFFFF
      !insertmacro OgkMoveControl $mui.InstFilesPage.ProgressBar 12 52 276 8
      !insertmacro OgkMoveControl $mui.InstFilesPage.Text 12 78 276 38
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w r1, i 0x50000000, i 0, i 0, i 0, i 0, p $mui.InstFilesPage, p 0, p 0, p 0) p.s'
      Pop $ogkUpdateNote
      System::Call 'user32::SetWindowLongW(p $ogkUpdateNote, i -12, i 0x7404)'
      !insertmacro OgkMoveControl $ogkUpdateNote 12 18 276 28
      ShowWindow $mui.InstFilesPage.ShowLogButton ${SW_HIDE}
      ShowWindow $mui.Button.Back ${SW_HIDE}
      ShowWindow $mui.Button.Next ${SW_HIDE}
      ShowWindow $mui.Button.Cancel ${SW_HIDE}
      OGKInstallerUi::Page /NOUNLOAD $mui.InstFilesPage
    FunctionEnd
    Function OgkProgressLeave
      IfAbort 0 ogk_progress_done
      SendMessage $ogkUpdateNote ${WM_SETTEXT} 0 "STR:OGKToolBox 不会自动启动"
      SendMessage $mui.InstFilesPage.ProgressBar 0x409 0 0x3544B7
      ShowWindow $mui.Button.Cancel ${SW_SHOW}
      EnableWindow $mui.Button.Cancel 1
      ShowWindow $mui.InstFilesPage.Log ${SW_SHOW}
      DetailPrint "安装中断：请重新下载安装包，并检查安装目录权限。"
      SendMessage $mui.InstFilesPage.Text ${WM_SETTEXT} 0 "STR:请重新下载，并检查安装目录权限。"
      ShowWindow $mui.InstFilesPage.Text ${SW_SHOW}
      ogk_progress_done:
    FunctionEnd
    Function OgkStartInstalledApp
      Push $1
      ${If} ${isUpdated}
        StrCpy $1 "--updated"
      ${Else}
        StrCpy $1 ""
      ${EndIf}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
      Pop $1
    FunctionEnd
    Function OgkFinishShow
      ${If} ${isUpdated}
        HideWindow
        Call OgkStartInstalledApp
        !insertmacro quitSuccess
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "安装完成" "现在即可使用"
      nsDialogs::Create 1018
      Pop $ogkPage
      ${NSD_CreateLabel} 12u 18u 276u 26u "准备就绪"
      Pop $0
      System::Call 'user32::SetWindowLongW(p r0, i -12, i 0x7403)'
      ${NSD_CreateCheckbox} 12u 108u 276u 24u "启动 OGKToolBox"
      Pop $ogkLaunchCheckbox
      ${NSD_Check} $ogkLaunchCheckbox
      ShowWindow $mui.Button.Back ${SW_HIDE}
      ShowWindow $mui.Button.Next ${SW_SHOW}
      EnableWindow $mui.Button.Next 1
      SendMessage $mui.Button.Next ${WM_SETTEXT} 0 "STR:完成"
      OGKInstallerUi::Page /NOUNLOAD $ogkPage
      nsDialogs::Show
    FunctionEnd
    Function OgkFinishLeave
      ${NSD_GetState} $ogkLaunchCheckbox $0
      ${If} $0 == ${BST_CHECKED}
        Call OgkStartInstalledApp
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customFinishPage
    Page custom OgkFinishShow OgkFinishLeave
  !macroend
!endif
