!include "nsDialogs.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

SetFont "Segoe UI" 9
ShowInstDetails hide
ShowUninstDetails hide

!ifndef BUILD_UNINSTALLER
Var MdDialog
Var MdPath
Var MdShortcut
Var MdShortcutChoice
Var MdLaunch
Var MdTitleFont
Var MdPathValue
Var MdScope
!endif

!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    # Skip the separate scope page for the usual install and single-scope updates.
    # The builder still owns elevation, explicit scope switches and dual-scope installs.
    ${If} $hasPerMachineInstallation == "1"
    ${AndIf} $hasPerUserInstallation == "0"
      StrCpy $isForceMachineInstall "1"
    ${ElseIf} $hasPerMachineInstallation == "0"
    ${OrIf} $hasPerUserInstallation == "0"
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !endif
!macroend

!macro customPageAfterChangeDir
  Page custom MdOptions MdOptionsLeave " "
  !define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "설치 완료"
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "Media Downloader 설치를 마쳤습니다."
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW MdProgress
!macroend

!macro customFinishPage
  Page custom MdFinished MdFinishedLeave " "
!macroend

!macro MdLabel x y width height caption color
  ${NSD_CreateLabel} ${x} ${y} ${width} ${height} "${caption}"
  Pop $0
  SetCtlColors $0 "${color}" "FFFFFF"
!macroend

!macro customHeader
!ifndef BUILD_UNINSTALLER
Function MdPrepare
  nsDialogs::Create 1018
  Pop $MdDialog
  ${If} $MdDialog == error
    Abort
  ${EndIf}
  SetCtlColors $MdDialog "" "FFFFFF"
  ${If} $MdTitleFont == ""
    CreateFont $MdTitleFont "Segoe UI" 16 600
  ${EndIf}
FunctionEnd

Function MdOptions
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "설치 옵션" "설치 위치와 바로가기를 선택하세요."
  Call MdPrepare
  !insertmacro MdLabel 12u 8u 90% 23u "Media Downloader" "142624"
  SendMessage $0 ${WM_SETFONT} $MdTitleFont 1
  !insertmacro MdLabel 12u 34u 90% 13u "동영상과 음악을 간편하게 저장하세요." "506660"
  !insertmacro MdLabel 12u 58u 90% 13u "설치 위치" "142624"

  ${If} $MdScope != $installMode
    StrCpy $MdScope $installMode
    StrCpy $MdPathValue $INSTDIR
    StrCpy $MdShortcutChoice ${BST_UNCHECKED}
    ReadRegStr $1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $1 != ""
    ${AndIf} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
      StrCpy $MdShortcutChoice ${BST_CHECKED}
    ${EndIf}
  ${EndIf}

  ${NSD_CreateText} 12u 74u 65% 16u "$MdPathValue"
  Pop $MdPath
  ${NSD_CreateButton} 75% 73u 64u 18u "찾아보기"
  Pop $0
  ${NSD_OnClick} $0 MdBrowse
  ${NSD_CreateCheckbox} 12u 100u 90% 15u "바탕화면에 바로가기 만들기"
  Pop $MdShortcut
  SetCtlColors $MdShortcut "142624" "FFFFFF"
  ${NSD_SetState} $MdShortcut $MdShortcutChoice

  ${If} $installMode == "all"
    !insertmacro MdLabel 12u 125u 90% 13u "이 PC의 모든 사용자에게 설치합니다." "506660"
  ${Else}
    !insertmacro MdLabel 12u 125u 90% 13u "현재 Windows 사용자에게 설치합니다." "506660"
  ${EndIf}

  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:설치"
  GetDlgItem $0 $HWNDPARENT 2
  SendMessage $0 ${WM_SETTEXT} 0 "STR:취소"
  ${If} $hasPerMachineInstallation != "1"
  ${OrIf} $hasPerUserInstallation != "1"
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
  ${EndIf}
  ${NSD_SetFocus} $MdPath
  nsDialogs::Show
FunctionEnd

Function MdBrowse
  Pop $0
  ${NSD_GetText} $MdPath $0
  nsDialogs::SelectFolderDialog "Media Downloader 설치 위치를 선택하세요." "$0"
  Pop $0
  ${If} $0 != error
    ${If} $0 != ""
      ${GetFileName} "$0" $1
      ${If} $1 != "${APP_FILENAME}"
        StrCpy $0 "$0\${APP_FILENAME}"
      ${EndIf}
      ${NSD_SetText} $MdPath "$0"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function MdOptionsLeave
  ${NSD_GetText} $MdPath $MdPathValue
  ${NSD_GetState} $MdShortcut $MdShortcutChoice
  StrCpy $0 $MdPathValue 2 1
  ${If} $0 != ":\"
    MessageBox MB_OK|MB_ICONEXCLAMATION "드라이브 문자로 시작하는 설치 경로를 입력하세요. 예: C:\Apps\Media Downloader"
    Abort
  ${EndIf}
  System::Call 'kernel32::GetFullPathNameW(w "$MdPathValue", i ${NSIS_MAX_STRLEN}, w .r1, p 0)i.r2'
  ${If} $2 == 0
  ${OrIf} $2 >= ${NSIS_MAX_STRLEN}
    MessageBox MB_OK|MB_ICONEXCLAMATION "설치 위치를 확인할 수 없습니다. 다른 폴더를 선택하세요."
    Abort
  ${EndIf}
  ${GetRoot} "$1" $2
  StrCpy $3 "$2\"
  ${If} $1 == $2
  ${OrIf} $1 == $3
    MessageBox MB_OK|MB_ICONEXCLAMATION "드라이브의 최상위 폴더에는 설치할 수 없습니다. 하위 폴더를 선택하세요."
    Abort
  ${EndIf}
  ReadRegStr $2 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $1 != $2
    System::Call 'kernel32::GetFileAttributesW(w r1)i.r3'
    ${If} $3 != -1
      IntOp $4 $3 & 0x400
      ${If} $4 != 0
        MessageBox MB_OK|MB_ICONEXCLAMATION "연결된 폴더에는 설치할 수 없습니다. 다른 폴더를 선택하세요."
        Abort
      ${EndIf}
    ${EndIf}
    ${If} ${FileExists} "$1"
    ${AndIfNot} ${FileExists} "$1\*.*"
      MessageBox MB_OK|MB_ICONEXCLAMATION "이 위치에 같은 이름의 파일이 있습니다. 다른 폴더를 선택하세요."
      Abort
    ${EndIf}
    ClearErrors
    FindFirst $3 $4 "$1\*"
    ${IfNot} ${Errors}
      ${Do}
        ${If} $4 != "."
        ${AndIf} $4 != ".."
          FindClose $3
          MessageBox MB_OK|MB_ICONEXCLAMATION "이 폴더에 다른 파일이 있습니다. 비어 있는 폴더를 선택하세요."
          Abort
        ${EndIf}
        ClearErrors
        FindNext $3 $4
      ${LoopUntil} ${Errors}
      FindClose $3
    ${EndIf}
  ${EndIf}
  StrCpy $INSTDIR $1
FunctionEnd

Function MdProgress
  !insertmacro MUI_HEADER_TEXT "설치 중" "Media Downloader에 필요한 파일을 준비하고 있습니다."
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:완료"
FunctionEnd

Function MdFinished
  !insertmacro MUI_HEADER_TEXT "설치 완료" "지금 바로 Media Downloader를 사용할 수 있습니다."
  Call MdPrepare
  !insertmacro MdLabel 12u 16u 90% 26u "설치가 완료되었습니다" "116C59"
  SendMessage $0 ${WM_SETFONT} $MdTitleFont 1
  !insertmacro MdLabel 12u 51u 90% 28u "시작 메뉴에서 Media Downloader를 열 수 있습니다." "506660"
  ${NSD_CreateCheckbox} 12u 88u 90% 16u "Media Downloader 실행"
  Pop $MdLaunch
  SetCtlColors $MdLaunch "142624" "FFFFFF"
  ${NSD_Check} $MdLaunch
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:완료"
  EnableWindow $0 1
  ${NSD_SetFocus} $0
  GetDlgItem $0 $HWNDPARENT 2
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  nsDialogs::Show
FunctionEnd

Function MdFinishedLeave
  ${NSD_GetState} $MdLaunch $0
  ${If} $0 == ${BST_CHECKED}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  ${EndIf}
FunctionEnd
!endif
!macroend

!macro customInstall
  # Silent installations retain electron-builder's existing shortcut behavior.
  ${If} $MdShortcutChoice == ${BST_UNCHECKED}
    ${If} ${FileExists} "$newDesktopLink"
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${EndIf}
  ${ElseIf} $MdShortcutChoice == ${BST_CHECKED}
    ${IfNot} ${FileExists} "$newDesktopLink"
      CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0
      WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
    ${EndIf}
  ${EndIf}
!macroend
