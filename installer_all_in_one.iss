; JmRemote All-in-One: one installer with JmRemote Hub and the eight JUCE plug-ins (Inno Setup 6.6 or later).
;
; It contains the finished installers of the hub and of each plug-in and runs the chosen ones without their
; windows. So every product keeps its own entry in Windows, its own uninstaller and its own way to update an
; older version, and can be updated on its own later. This installer leaves no entry of its own.
;
; build_all_in_one_windows.ps1 calls it with:
;   /DHubVersion=<version>  /DHubSetup=<path>  /DLicenses=<path of the joined licence texts>
;   /DSuffix=_unsigned      only for a test build
;
; Without windows: /VERYSILENT /SUPPRESSMSGBOXES /PRODUCTS="hub,ZeroEQ" /FORMATS="vst3,clap" (left out = all)

#ifndef HubSetup
  #error Run build_all_in_one_windows.ps1: it passes the versions and the installers.
#endif
#ifndef Suffix
  #define Suffix ""
#endif

#define MyAppName "JmRemote All-in-One"
#define MyAppPublisher "Jun Murakami"
#define MyAppURL "https://jun-murakami.web.app"

; The plug-ins' repositories are next to this one. Each has its version in a file.
#define VersionOf(str Name) Local[0] = FileOpen(SourcePath + "..\" + Name + "\VERSION"), Local[1] = Trim(FileRead(Local[0])), FileClose(Local[0]), Local[1]
#define SetupOf(str Name) "..\" + Name + "\releases\" + VersionOf(Name) + "\" + Name + "_" + VersionOf(Name) + "_Windows_Setup.exe"

[Setup]
AppName={#MyAppName}
AppVersion={#HubVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
CreateAppDir=no
Uninstallable=no
LicenseFile={#Licenses}
OutputDir=releases\{#HubVersion}
OutputBaseFilename=JmRemote_AllInOne_{#HubVersion}_Windows_Setup{#Suffix}
SetupIconFile=hub\apps\hub-tauri\icons\icon.ico
; The installers inside are compressed already.
Compression=none
SolidCompression=no
WizardStyle=modern dynamic zircon
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableWelcomePage=no
DisableReadyPage=no
DisableFinishedPage=no
ShowLanguageDialog=no
; Nothing is closed for the user: a DAW may have unsaved work. See PrepareToInstall.
CloseApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel2=This will install JmRemote Hub and the plug-ins you choose:%n%nMixCompare, ZeroEQ, ZeroComp, ZeroLimit, ZeroGate, ZeroStrip, TinyVU and TestTone.%n%nVersions that are already installed are updated in place.%n%nPlease close your DAW before continuing.

[Files]
Source: "{#HubSetup}"; DestDir: "{tmp}"; DestName: "hub.exe"; Flags: ignoreversion; Check: IsWanted('hub')
Source: "{#SetupOf('MixCompare')}"; DestDir: "{tmp}"; DestName: "MixCompare.exe"; Flags: ignoreversion; Check: IsWanted('MixCompare')
Source: "{#SetupOf('ZeroEQ')}"; DestDir: "{tmp}"; DestName: "ZeroEQ.exe"; Flags: ignoreversion; Check: IsWanted('ZeroEQ')
Source: "{#SetupOf('ZeroComp')}"; DestDir: "{tmp}"; DestName: "ZeroComp.exe"; Flags: ignoreversion; Check: IsWanted('ZeroComp')
Source: "{#SetupOf('ZeroLimit')}"; DestDir: "{tmp}"; DestName: "ZeroLimit.exe"; Flags: ignoreversion; Check: IsWanted('ZeroLimit')
Source: "{#SetupOf('ZeroGate')}"; DestDir: "{tmp}"; DestName: "ZeroGate.exe"; Flags: ignoreversion; Check: IsWanted('ZeroGate')
Source: "{#SetupOf('ZeroStrip')}"; DestDir: "{tmp}"; DestName: "ZeroStrip.exe"; Flags: ignoreversion; Check: IsWanted('ZeroStrip')
Source: "{#SetupOf('TinyVU')}"; DestDir: "{tmp}"; DestName: "TinyVU.exe"; Flags: ignoreversion; Check: IsWanted('TinyVU')
Source: "{#SetupOf('TestTone')}"; DestDir: "{tmp}"; DestName: "TestTone.exe"; Flags: ignoreversion; Check: IsWanted('TestTone')

[Run]
Filename: "{code:HubExe}"; Description: "{cm:LaunchProgram,JmRemote Hub}"; Flags: nowait postinstall skipifsilent; Check: IsHubInstalled

[Code]
const
  UninstallEntries = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\';
  // The order of the formats everywhere below
  VST3 = 0;
  CLAP = 1;
  AAX = 2;
  APP = 3;

type
  TProduct = record
    Id: String;          // 'hub', or the name of the plug-in
    Title: String;
    About: String;
    Version: String;     // in this installer
    AppId: String;       // of its own installer
    OldAppId: String;    // which it shared with another product before 1.5.0, or ''
    Installed: String;   // the newest version found on this computer, or ''
    Newer: Boolean;      // that one is newer than ours: left alone
    InUse: Boolean;      // a program has it open, and the user chose to skip it
    Done: Boolean;
    Problem: String;     // why it was not installed
  end;

var
  Products: array of TProduct;
  FormatIds, FormatTitles: array of String;
  ProductPage, FormatPage: TInputOptionWizardPage;
  DownloadPage: TDownloadWizardPage;
  RestartNeeded: Boolean;

// --- What is installed ------------------------------------------------------------------------------------
// The same rules as in the plug-ins' own installers (PreviousFolder and PreviousAppFolder there).

function UninstallValue(P: Integer; Name: String; var Value: String): Boolean;
begin
  Result := RegQueryStringValue(HKLM64, UninstallEntries + Products[P].AppId + '_is1', Name, Value);
end;

function PluginFolder(P: Integer; Key, Default: String): String;
var
  Path: String;
begin
  Result := Default;
  if RegQueryStringValue(HKLM64, Key, Products[P].Id, Path) and (FileExists(Path) or DirExists(Path)) then
    Result := ExtractFileDir(Path);
end;

function AppFolder(P: Integer): String;
var
  Name, Folder, Group, OldGroup, Target: String;
  Shell, Shortcut: Variant;
begin
  Name := Products[P].Id;
  Result := ExpandConstant('{autopf}\') + Name;
  if UninstallValue(P, 'Inno Setup CodeFile: StandalonePath', Folder) and FileExists(Folder + '\' + Name + '.exe') then
  begin
    Result := Folder;
    Exit;
  end;
  if not UninstallValue(P, 'Inno Setup: Icon Group', Group) then
  begin
    Group := Name;
    if (Products[P].OldAppId <> '') and
       RegQueryStringValue(HKLM64, UninstallEntries + Products[P].OldAppId + '_is1', 'Inno Setup: Icon Group', OldGroup) then
      Group := OldGroup;
  end;
  Group := ExpandConstant('{commonprograms}') + '\' + Group + '\' + Name + '.lnk';
  if FileExists(Group) then
  begin
    try
      Shell := CreateOleObject('WScript.Shell');
      Shortcut := Shell.CreateShortcut(Group);
      Target := Shortcut.TargetPath;
      if FileExists(Target) then
        Result := ExtractFileDir(Target);
    except
      Log('Could not read ' + Group + ': ' + GetExceptionMessage);
    end;
  end;
end;

function HubExe(Param: String): String;
var
  Folder: String;
begin
  if not UninstallValue(0, 'Inno Setup: App Path', Folder) then
    Folder := ExpandConstant('{autopf}\JmRemote Hub');
  Result := Folder + '\jmremote-hub.exe';
end;

// The program file of one format, whether it is there or not
function FormatFile(P, Format: Integer): String;
var
  Name: String;
begin
  Name := Products[P].Id;
  case Format of
    VST3: Result := PluginFolder(P, 'Software\VST3', ExpandConstant('{commoncf64}\VST3')) + '\' + Name + '.vst3\Contents\x86_64-win\' + Name + '.vst3';
    CLAP: Result := PluginFolder(P, 'Software\CLAP', ExpandConstant('{commoncf64}\CLAP')) + '\' + Name + '.clap';
    AAX: Result := PluginFolder(P, 'Software\Avid\ProTools\AAX', ExpandConstant('{commoncf64}\Avid\Audio\Plug-Ins')) + '\' + Name + '.aaxplugin\Contents\x64\' + Name + '.aaxplugin';
  else
    Result := AppFolder(P) + '\' + Name + '.exe';
  end;
end;

function IsOlder(A, B: String): Boolean;
var
  PackedA, PackedB: Int64;
begin
  Result := StrToVersion(A, PackedA) and StrToVersion(B, PackedB) and (ComparePackedVersion(PackedA, PackedB) < 0);
end;

// '1.5.0.0' -> '1.5.0'
function ShortVersion(Version: String): String;
begin
  Result := Version;
  if (Length(Result) > 6) and (Copy(Result, Length(Result) - 1, 2) = '.0') then
    Result := Copy(Result, 1, Length(Result) - 2);
end;

procedure LookAtInstalled(P: Integer);
var
  I, Count: Integer;
  FileName, Version: String;
begin
  Count := 1;
  if P > 0 then
    Count := GetArrayLength(FormatIds);
  for I := 0 to Count - 1 do
  begin
    if P = 0 then
      FileName := HubExe('')
    else
      FileName := FormatFile(P, I);
    if not FileExists(FileName) then
      Continue;
    if not GetVersionNumbersString(FileName, Version) then
      Version := '0.0.0.0'; // the CLAP files have none
    Version := ShortVersion(Version);
    Log('Found ' + FileName + ' ' + Version);
    if (Products[P].Installed = '') or IsOlder(Products[P].Installed, Version) then
      Products[P].Installed := Version;
  end;
  // The files of some versions before 1.5.0 have a version that is too low
  if (Products[P].Installed <> '') and UninstallValue(P, 'DisplayVersion', Version) and IsOlder(Products[P].Installed, Version) then
    Products[P].Installed := Version;
  Products[P].Newer := (Products[P].Installed <> '') and IsOlder(Products[P].Version, Products[P].Installed);
end;

procedure AddProduct(Id, Title, About, Version, AppId, OldAppId: String);
var
  P: Integer;
begin
  P := GetArrayLength(Products);
  SetArrayLength(Products, P + 1);
  Products[P].Id := Id;
  Products[P].Title := Title;
  Products[P].About := About;
  Products[P].Version := Version;
  Products[P].AppId := AppId;
  Products[P].OldAppId := OldAppId;
  LookAtInstalled(P);
end;

procedure AddFormat(Id, Title: String);
var
  I: Integer;
begin
  I := GetArrayLength(FormatIds);
  SetArrayLength(FormatIds, I + 1);
  SetArrayLength(FormatTitles, I + 1);
  FormatIds[I] := Id;
  FormatTitles[I] := Title;
end;

// --- What is chosen ---------------------------------------------------------------------------------------

function IsChosen(P: Integer): Boolean;
begin
  Result := ProductPage.Values[P] and not Products[P].Newer;
end;

function WantsPlugins: Boolean;
var
  P: Integer;
begin
  Result := False;
  for P := 1 to GetArrayLength(Products) - 1 do
    Result := Result or IsChosen(P);
end;

// The chosen formats, and those that are there already: otherwise one plug-in would have two versions
function ComponentsOf(P: Integer): String;
var
  I: Integer;
begin
  Result := '';
  for I := 0 to GetArrayLength(FormatIds) - 1 do
    if FormatPage.Values[I] or FileExists(FormatFile(P, I)) then
    begin
      if Result <> '' then
        Result := Result + ',';
      Result := Result + FormatIds[I];
    end;
end;

function FormatNames(Components: String): String;
var
  I: Integer;
begin
  Result := '';
  for I := 0 to GetArrayLength(FormatIds) - 1 do
    if Pos(',' + FormatIds[I] + ',', ',' + Components + ',') > 0 then
    begin
      if Result <> '' then
        Result := Result + ', ';
      Result := Result + FormatTitles[I];
    end;
end;

// Used by [Files]: only what is needed is unpacked
function IsWanted(Id: String): Boolean;
var
  P: Integer;
begin
  Result := False;
  for P := 0 to GetArrayLength(Products) - 1 do
    if Products[P].Id = Id then
      Result := IsChosen(P) and not Products[P].InUse and ((P = 0) or (ComponentsOf(P) <> ''));
end;

function IsHubInstalled: Boolean;
begin
  Result := Products[0].Done and FileExists(HubExe(''));
end;

// Is Id in the comma-separated command line parameter? Without the parameter: Default
function InParameter(Name, Id: String; Default: Boolean): Boolean;
var
  List: String;
begin
  List := ExpandConstant('{param:' + Name + '|*}');
  if List = '*' then
    Result := Default
  else
  begin
    StringChangeEx(List, ' ', '', True);
    Result := Pos(',' + Lowercase(Id) + ',', ',' + Lowercase(List) + ',') > 0;
  end;
end;

// --- The pages --------------------------------------------------------------------------------------------

procedure InitializeWizard;
var
  P, I: Integer;
  Note: String;
  Any, Found: Boolean;
begin
  DownloadPage := CreateDownloadPage(SetupMessage(msgWizardPreparing), SetupMessage(msgPreparingDesc), nil);

  AddFormat('vst3', 'VST3');
  AddFormat('clap', 'CLAP');
  AddFormat('aax', 'AAX');
  AddFormat('standalone', 'Standalone');

  // build_all_in_one_windows.ps1 compares the AppIds with the ones in the products' own installer.iss
  AddProduct('hub', 'JmRemote Hub', 'control the plug-ins from a phone', '{#HubVersion}', '{7D0B8C52-6A3E-4C1F-9E57-2B1D4F0A93C6}', '');
  AddProduct('MixCompare', 'MixCompare', 'compare your mix with references', '{#VersionOf('MixCompare')}', '{5C6E4FB0-9F62-11F0-957F-005056928F3B}', '');
  AddProduct('ZeroEQ', 'ZeroEQ', 'equalizer', '{#VersionOf('ZeroEQ')}', '{83508534-C3E4-4C55-97B8-C4570E27DBAF}', '{958903A3-15F0-41FA-A06C-E438C7396F46}');
  AddProduct('ZeroComp', 'ZeroComp', 'compressor', '{#VersionOf('ZeroComp')}', '{61922569-E62F-4E1A-A6AE-ED04C2452FFD}', '{958903A3-15F0-41FA-A06C-E438C7396F46}');
  AddProduct('ZeroLimit', 'ZeroLimit', 'limiter', '{#VersionOf('ZeroLimit')}', '{4E2EA4A1-0EA5-4945-A9A5-1CF67973AD7E}', '');
  AddProduct('ZeroGate', 'ZeroGate', 'gate', '{#VersionOf('ZeroGate')}', '{66B7D6E7-62BA-409E-80B5-3A076D3D9B31}', '');
  AddProduct('ZeroStrip', 'ZeroStrip', 'channel strip with the four above', '{#VersionOf('ZeroStrip')}', '{5AB10E7A-BD41-4B99-A7A6-4A83F749ABDB}', '');
  AddProduct('TinyVU', 'TinyVU', 'VU meter', '{#VersionOf('TinyVU')}', '{667284DD-8936-415D-940D-65B93319916B}', '{52EC344B-36B5-432A-B6B9-224DA0E0F7AC}');
  AddProduct('TestTone', 'TestTone', 'test signals', '{#VersionOf('TestTone')}', '{BFD5BD46-AABF-45DF-8E16-0BDE0FB5C3CC}', '{52EC344B-36B5-432A-B6B9-224DA0E0F7AC}');

  ProductPage := CreateInputOptionPage(wpLicense, 'Select Products', 'What should be installed?',
    'Select the products to install, then click Next. The plug-in formats are on the next page.', False, True);
  for P := 0 to GetArrayLength(Products) - 1 do
  begin
    Note := Products[P].Version;
    if Products[P].Newer then
      Note := Products[P].Installed + ' is installed (newer)'
    else if Products[P].Installed = Products[P].Version then
      Note := Note + ' (installed)'
    else if Products[P].Installed <> '' then
      Note := 'update to ' + Note;
    ProductPage.CheckListBox.AddCheckBox(Products[P].Title + ' - ' + Products[P].About, Note, 0,
      not Products[P].Newer and InParameter('PRODUCTS', Products[P].Id, True), not Products[P].Newer, False, False, nil);
  end;

  FormatPage := CreateInputOptionPage(ProductPage.ID, 'Select Plug-in Formats', 'Which formats should be installed?',
    'The formats apply to all selected plug-ins. A format that is already installed is updated even if it is not ' +
    'selected here, so that no plug-in is left in two versions.', False, False);
  FormatPage.Add('VST3 (most DAWs)');
  FormatPage.Add('CLAP (Bitwig Studio, REAPER, FL Studio and others)');
  FormatPage.Add('AAX (Pro Tools)');
  FormatPage.Add('Standalone applications');
  // The formats that are in use on this computer, or all of them on a new one
  Any := False;
  for I := 0 to GetArrayLength(FormatIds) - 1 do
  begin
    Found := False;
    for P := 1 to GetArrayLength(Products) - 1 do
      Found := Found or FileExists(FormatFile(P, I));
    FormatPage.Values[I] := Found;
    Any := Any or Found;
  end;
  for I := 0 to GetArrayLength(FormatIds) - 1 do
    FormatPage.Values[I] := InParameter('FORMATS', FormatIds[I], FormatPage.Values[I] or not Any);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (PageID = FormatPage.ID) and not WantsPlugins;
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
var
  P: Integer;
begin
  Result := 'Products:' + NewLine;
  for P := 0 to GetArrayLength(Products) - 1 do
    if IsChosen(P) then
    begin
      Result := Result + Space + Products[P].Title + ' ' + Products[P].Version;
      if P > 0 then
        Result := Result + ': ' + FormatNames(ComponentsOf(P));
      Result := Result + NewLine;
    end;
end;

// --- Before the installation ------------------------------------------------------------------------------

// Same check as in the plug-ins' installers
function NeedsVCRedist: Boolean;
var
  Version: String;
begin
  Result := not RegQueryStringValue(HKLM64, 'SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Version', Version) and
            not RegQueryStringValue(HKLM64, 'SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x64', 'Version', Version);
  if not Result then
    Result := CompareStr(Version, 'v14.30') < 0;
end;

procedure DownloadVCRedist;
begin
  if SuppressibleMsgBox('The plug-ins need the Microsoft Visual C++ Redistributables, which are not installed.' + #13#10 + #13#10 +
                        'Would you like to download and install them now?', mbConfirmation, MB_YESNO, IDYES) = IDYES then
  begin
    DownloadPage.Clear;
    DownloadPage.Add('https://aka.ms/vs/17/release/vc_redist.x64.exe', 'vc_redist.x64.exe', '');
    DownloadPage.Show;
    try
      try
        DownloadPage.Download;
      except
        SuppressibleMsgBox('Failed to download the Visual C++ Redistributables.' + #13#10 + #13#10 +
                           'The plug-ins may not work without them. You can download them from:' + #13#10 +
                           'https://aka.ms/vs/17/release/vc_redist.x64.exe', mbError, MB_OK, IDOK);
      end;
    finally
      DownloadPage.Hide;
    end;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  P: Integer;
  Something: Boolean;
begin
  Result := True;
  if CurPageID = ProductPage.ID then
  begin
    if not IsChosen(0) and not WantsPlugins then
    begin
      SuppressibleMsgBox('Please select at least one product.', mbInformation, MB_OK, IDOK);
      Result := False;
    end;
  end
  else if CurPageID = FormatPage.ID then
  begin
    Something := IsChosen(0);
    for P := 1 to GetArrayLength(Products) - 1 do
      Something := Something or (IsChosen(P) and (ComponentsOf(P) <> ''));
    if not Something then
    begin
      SuppressibleMsgBox('Please select at least one format.', mbInformation, MB_OK, IDOK);
      Result := False;
    end;
  end
  else if (CurPageID = wpReady) and WantsPlugins and NeedsVCRedist then
    DownloadVCRedist;
end;

function SetFileAttributes(lpFileName: String; dwFileAttributes: Cardinal): Bool;
  external 'SetFileAttributesW@kernel32.dll stdcall';

// Same check as in the plug-ins' installers: true while a program has the file open
function FileInUse(Path: String): Boolean;
var
  Stream: TFileStream;
  I: Integer;
begin
  Result := False;
  if not FileExists(Path) then
    Exit;
  SetFileAttributes(Path, FILE_ATTRIBUTE_NORMAL);
  for I := 1 to 4 do
  begin
    try
      Stream := TFileStream.Create(Path, fmOpenReadWrite or fmShareExclusive);
      Stream.Free;
      Result := False;
      Exit;
    except
      Result := True;
      Sleep(250);
    end;
  end;
  Log('In use: ' + Path);
end;

// Looks for plug-ins that a DAW has open. They are skipped, or tried again once the DAW is closed: nothing
// is closed here. The hub closes itself for its installer.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  P, I, Left: Integer;
  Names: String;
begin
  Result := '';
  repeat
    Names := '';
    Left := 0;
    for P := 0 to GetArrayLength(Products) - 1 do
    begin
      Products[P].InUse := False;
      if (P > 0) and IsChosen(P) then
        for I := 0 to GetArrayLength(FormatIds) - 1 do
          Products[P].InUse := Products[P].InUse or FileInUse(FormatFile(P, I));
      if Products[P].InUse then
        Names := Names + #13#10 + Products[P].Title
      else if IsChosen(P) then
        Left := Left + 1;
    end;
    if Names = '' then
      Exit;
  until SuppressibleTaskDialogMsgBox('Some plug-ins are in use', 'Please close your DAW and the standalone applications of:' + #13#10 + Names,
          mbConfirmation, MB_YESNO, ['&Try again', '&Skip these plug-ins'], 0, IDNO) = IDNO;
  if Left = 0 then
    Result := 'All selected plug-ins are in use. Please close your DAW and try again.';
end;

// --- The installation -------------------------------------------------------------------------------------

procedure InstallProduct(P: Integer);
var
  Parameters: String;
  Code: Integer;
begin
  Parameters := '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /RESTARTEXITCODE=3010';
  if P > 0 then
    Parameters := Parameters + ' /NOCLOSEAPPLICATIONS /COMPONENTS="' + ComponentsOf(P) + '"';
  if ExpandConstant('{log}') <> '' then
    Parameters := Parameters + ' /LOG="' + ChangeFileExt(ExpandConstant('{log}'), '') + '-' + Products[P].Id + '.txt"';
  Log('Running the installer of ' + Products[P].Title + ' ' + Parameters);
  if not Exec(ExpandConstant('{tmp}\') + Products[P].Id + '.exe', Parameters, '', SW_HIDE, ewWaitUntilTerminated, Code) then
    Products[P].Problem := SysErrorMessage(Code)
  else if (Code = 0) or (Code = 3010) then
  begin
    Products[P].Done := True;
    RestartNeeded := RestartNeeded or (Code = 3010);
  end
  else
    Products[P].Problem := 'its installer stopped with code ' + IntToStr(Code);
  Log(Products[P].Title + ': exit code ' + IntToStr(Code));
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  P, Count, Current, Code: Integer;
  Redist: String;
begin
  if CurStep <> ssPostInstall then
    Exit;

  Count := 0;
  for P := 0 to GetArrayLength(Products) - 1 do
    if IsWanted(Products[P].Id) then
      Count := Count + 1;
  WizardForm.FilenameLabel.Caption := '';
  WizardForm.ProgressGauge.Max := Count;
  WizardForm.ProgressGauge.Position := 0;

  Redist := ExpandConstant('{tmp}\vc_redist.x64.exe');
  if FileExists(Redist) then
  begin
    WizardForm.StatusLabel.Caption := 'Installing the Microsoft Visual C++ Redistributables...';
    WizardForm.ProgressGauge.Style := npbstMarquee; // it does not tell how far it is
    if Exec(Redist, '/quiet /norestart', '', SW_HIDE, ewWaitUntilTerminated, Code) then
      RestartNeeded := RestartNeeded or (Code = 3010);
    WizardForm.ProgressGauge.Style := npbstNormal;
    Log('Visual C++ Redistributables: exit code ' + IntToStr(Code));
  end;

  Current := 0;
  for P := 0 to GetArrayLength(Products) - 1 do
    if IsWanted(Products[P].Id) then
    begin
      Current := Current + 1;
      WizardForm.StatusLabel.Caption := Format('Installing %s %s (%d of %d)...', [Products[P].Title, Products[P].Version, Current, Count]);
      InstallProduct(P);
      WizardForm.ProgressGauge.Position := Current;
    end
    else if Products[P].InUse then
      Products[P].Problem := 'in use by another program';
end;

function NeedRestart: Boolean;
begin
  Result := RestartNeeded;
end;

function Problems: String;
var
  P: Integer;
begin
  Result := '';
  for P := 0 to GetArrayLength(Products) - 1 do
    if Products[P].Problem <> '' then
      Result := Result + #13#10 + Products[P].Title + ': ' + Products[P].Problem;
end;

function GetCustomSetupExitCode: Integer;
begin
  Result := 0;
  if Problems <> '' then
    Result := 1;
end;

procedure CurPageChanged(CurPageID: Integer);
var
  P: Integer;
  Names, Text: String;
begin
  if CurPageID <> wpFinished then
    Exit;
  Names := '';
  for P := 0 to GetArrayLength(Products) - 1 do
    if Products[P].Done then
    begin
      if Names <> '' then
        Names := Names + ', ';
      Names := Names + Products[P].Title;
    end;
  Text := '';
  if Names <> '' then
    Text := 'Installed: ' + Names + '.' + #13#10 + #13#10 +
            'Each of them has its own entry in the list of installed apps in Windows Settings.';
  if Problems <> '' then
  begin
    WizardForm.FinishedHeadingLabel.Caption := 'Not everything was installed';
    if Text <> '' then
      Text := Text + #13#10 + #13#10;
    Text := Text + 'Not installed:' + Problems + #13#10 + #13#10 + 'Close your DAW and run this installer again for these.';
  end;
  WizardForm.FinishedLabel.Caption := Text;
  WizardForm.IncTopDecHeight(WizardForm.RunList, WizardForm.AdjustLabelHeight(WizardForm.FinishedLabel) + ScaleY(8));
end;
