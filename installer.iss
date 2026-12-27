; JmRemote Hub installer script for Inno Setup, in the style of the plugins' installers.
; Requires Inno Setup 6.6.0 or later (WizardStyle: dynamic, zircon).
;
; build_windows.ps1 calls it with:
;   /DMyAppVersion=<version>   from hub/Cargo.toml
;   /DHubExe=<path>            the (signed) app exe to pack
;   /DSign /Shubsign=<command> sign the installer and the uninstaller (left out with -SkipCodeSign)

#define MyAppName "JmRemote Hub"
#define MyAppPublisher "Jun Murakami"
#define MyAppURL "https://jun-murakami.web.app"
#define MyAppExeName "jmremote-hub.exe"

#ifndef MyAppVersion
  #error Run build_windows.ps1: it passes the version and the app exe.
#endif

[Setup]
AppId={{7D0B8C52-6A3E-4C1F-9E57-2B1D4F0A93C6}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile=LICENSE
OutputDir=releases\{#MyAppVersion}
OutputBaseFilename=JmRemoteHub_{#MyAppVersion}_Windows_Setup
SetupIconFile=hub\apps\hub-tauri\icons\icon.ico
UninstallDisplayIcon={uninstallexe}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern dynamic zircon
PrivilegesRequired=admin
; The "Start at login" entry belongs to the user, see [Registry].
UsedUserAreasWarning=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableDirPage=no
DirExistsWarning=no
DisableWelcomePage=no
DisableReadyPage=no
DisableFinishedPage=no
ShowLanguageDialog=no
UsePreviousAppDir=yes
; A running hub sits in the tray and only hides when its window is closed: Setup lists it and ends it.
CloseApplications=force
RestartApplications=no
#ifdef Sign
SignTool=hubsign
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#HubExe}"; DestDir: "{app}"; DestName: "{#MyAppExeName}"; Flags: ignoreversion
Source: "LICENSE"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Registry]
; The hub writes its "Start at login" entry itself (src/login_start/windows.rs). Nothing is written
; here: uninstalling only removes the entry. An update does not touch it.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "{#MyAppName}"; Flags: dontcreatekey uninsdeletevalue

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing Microsoft Edge WebView2 Runtime..."; Check: NeedsWebView2; Flags: waituntilterminated skipifdoesntexist
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM {#MyAppExeName}"; Flags: runhidden; RunOnceId: "StopHub"

[UninstallDelete]
; Plugins read this file to find a running hub. A hub that is ended from outside leaves it behind.
Type: files; Name: "{localappdata}\JmRemote\hub.json"

[Code]
const
  WebView2Url = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';
  WebView2Page = 'https://developer.microsoft.com/microsoft-edge/webview2/';
  // The hub's test builds were MSI packages in the same folder.
  MsiUpgradeCode = '{b36c5479-2827-57d4-a65d-640143574cd1}';

var
  DownloadPage: TDownloadWizardPage;

function MsiEnumRelatedProducts(UpgradeCode: String; Reserved, Index: Cardinal; ProductCode: String): Cardinal;
  external 'MsiEnumRelatedProductsW@msi.dll stdcall setuponly';

// The hub's window needs the WebView2 Runtime. Windows 11 has it, an older Windows 10 may not.
function NeedsWebView2(): Boolean;
var
  Key, Version: String;
begin
  Key := 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := not ((RegQueryStringValue(HKLM32, Key, 'pv', Version) or
                  RegQueryStringValue(HKCU, Key, 'pv', Version)) and
                 (Version <> '') and (Version <> '0.0.0.0'));
end;

procedure InitializeWizard;
begin
  DownloadPage := CreateDownloadPage(SetupMessage(msgWizardPreparing), SetupMessage(msgPreparingDesc), nil);
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID <> wpReady) or not NeedsWebView2() then
    Exit;

  if SuppressibleMsgBox('Microsoft Edge WebView2 Runtime is required but not installed.' + #13#10 + #13#10 +
                        'Would you like to download and install it now?', mbConfirmation, MB_YESNO, IDYES) = IDYES then
  begin
    DownloadPage.Clear;
    DownloadPage.Add(WebView2Url, 'MicrosoftEdgeWebview2Setup.exe', '');
    DownloadPage.Show;
    try
      try
        DownloadPage.Download;
      except
        SuppressibleMsgBox('Failed to download the WebView2 Runtime.' + #13#10 + #13#10 +
                           'JmRemote Hub will not start without it. You can download it from:' + #13#10 +
                           WebView2Page, mbError, MB_OK, IDOK);
      end;
    finally
      DownloadPage.Hide;
    end;
  end
  else
    SuppressibleMsgBox('JmRemote Hub will not start without the WebView2 Runtime.' + #13#10 + #13#10 +
                       'You can download it later from:' + #13#10 +
                       WebView2Page, mbInformation, MB_OK, IDOK);
end;

// Removes an MSI test build first. Left in place, it would keep its own entry in the list of
// installed apps, and uninstalling that one later would delete the files installed here.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ProductCode: String;
  ResultCode: Integer;
begin
  Result := '';
  ProductCode := StringOfChar(' ', 39);
  if MsiEnumRelatedProducts(MsiUpgradeCode, 0, 0, ProductCode) <> 0 then
    Exit;
  ProductCode := Copy(ProductCode, 1, 38);
  Log('Removing the MSI test build ' + ProductCode);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM {#MyAppExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  if not Exec(ExpandConstant('{sys}\msiexec.exe'), '/x ' + ProductCode + ' /qn /norestart', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) or (ResultCode <> 0) then
    Result := 'The earlier JmRemote Hub could not be removed (' + IntToStr(ResultCode) + ').' + #13#10 +
              'Please uninstall it in Windows Settings and try again.';
end;
