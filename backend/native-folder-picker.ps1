param([switch]$CompileOnly, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# Fixed native interop; request data is JSON on stdin, never executable text.
# https://learn.microsoft.com/windows/win32/shell/common-file-dialog
$source = @'
using System;
using System.Runtime.InteropServices;

namespace AWIW {
  [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
  internal class FileOpenDialog { }

  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr types);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem folder);
    void SetFolder(IShellItem folder);
    void GetFolder(out IShellItem folder);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem result);
    void AddPlace(IShellItem place, uint alignment);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string extension);
    void Close(int result);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr filter);
  }

  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IShellItem {
    void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint kind, out IntPtr name);
    void GetAttributes(uint mask, out uint attributes);
    void Compare(IShellItem other, uint hint, out int order);
  }

  public static class FolderPicker {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string path, IntPtr bindContext, ref Guid iid, out IShellItem item);
    // Exercises COM setup without displaying UI, used by the backend integration test.
    public static uint Check(string initialPath) {
      IFileDialog dialog = null;
      IShellItem initial = null;
      try {
        dialog = (IFileDialog)new FileOpenDialog();
        uint options;
        dialog.GetOptions(out options);
        dialog.SetOptions(options | 0x20U | 0x40U | 0x800U | 0x02000000U);
        if (!String.IsNullOrEmpty(initialPath)) {
          Guid iid = typeof(IShellItem).GUID;
          SHCreateItemFromParsingName(initialPath, IntPtr.Zero, ref iid, out initial);
          dialog.SetFolder(initial);
        }
        dialog.GetOptions(out options);
        return options;
      } finally {
        if (initial != null) Marshal.ReleaseComObject(initial);
        if (dialog != null) Marshal.ReleaseComObject(dialog);
      }
    }

    public static string Pick(string initialPath) {
      IFileDialog dialog = null;
      IShellItem initial = null;
      IShellItem selected = null;
      IntPtr name = IntPtr.Zero;
      try {
        dialog = (IFileDialog)new FileOpenDialog();
        uint options;
        dialog.GetOptions(out options);
        // Folder selection, real filesystem only, existing path, no recent-item writes.
        dialog.SetOptions(options | 0x20U | 0x40U | 0x800U | 0x02000000U);
        dialog.SetTitle("AWIW - Choose a folder");
        if (!String.IsNullOrEmpty(initialPath)) {
          Guid iid = typeof(IShellItem).GUID;
          SHCreateItemFromParsingName(initialPath, IntPtr.Zero, ref iid, out initial);
          dialog.SetFolder(initial);
        }
        int result = dialog.Show(IntPtr.Zero);
        if (result == unchecked((int)0x800704C7)) return null;
        Marshal.ThrowExceptionForHR(result);
        dialog.GetResult(out selected);
        selected.GetDisplayName(0x80058000U, out name); // SIGDN_FILESYSPATH
        return Marshal.PtrToStringUni(name);
      } finally {
        if (name != IntPtr.Zero) Marshal.FreeCoTaskMem(name);
        if (selected != null) Marshal.ReleaseComObject(selected);
        if (initial != null) Marshal.ReleaseComObject(initial);
        if (dialog != null) Marshal.ReleaseComObject(dialog);
      }
    }
  }
}
'@

try {
  Add-Type -TypeDefinition $source -Language CSharp
  if ($CompileOnly) {
    [Console]::WriteLine('{"compiled":true}')
    exit 0
  }
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  if ($CheckOnly) {
    $options = [AWIW.FolderPicker]::Check([string]$request.initialPath)
    [Console]::WriteLine((@{ ready = $true; options = $options; initialPath = $request.initialPath } | ConvertTo-Json -Compress))
    exit 0
  }
  $selected = [AWIW.FolderPicker]::Pick([string]$request.initialPath)
  if ($null -eq $selected) { $result = @{ cancelled = $true } }
  else { $result = @{ cancelled = $false; path = $selected } }
  [Console]::WriteLine(($result | ConvertTo-Json -Compress))
} catch {
  [Console]::Error.WriteLine('AWIW native folder picker failed.')
  exit 1
}
