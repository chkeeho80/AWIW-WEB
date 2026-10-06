$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

# Fixed native code. All filesystem paths and identities arrive as JSON on stdin.
$source = @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace AWIW {
  public sealed class PublicationFailure : Exception {
    public readonly string Reason;
    public readonly int NativeError;
    public PublicationFailure(string reason, int error) { Reason = reason; NativeError = error; }
  }

  public sealed class DownloadPublication : IDisposable {
    [StructLayout(LayoutKind.Sequential)]
    private struct FileInformation {
      public uint Attributes;
      public System.Runtime.InteropServices.ComTypes.FILETIME Creation;
      public System.Runtime.InteropServices.ComTypes.FILETIME Access;
      public System.Runtime.InteropServices.ComTypes.FILETIME Write;
      public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInformation info);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool MoveFileExW(string existing, string destination, uint flags);

    private readonly List<SafeFileHandle> guards = new List<SafeFileHandle>();
    private SafeFileHandle stage;
    private FileInformation verified;
    private string temporary, target;

    private static string NativePath(string value) {
      if (value.StartsWith(@"\\", StringComparison.Ordinal)) return @"\\?\UNC\" + value.Substring(2);
      return @"\\?\" + value;
    }
    private static ulong Index(FileInformation info) { return ((ulong)info.IndexHigh << 32) | info.IndexLow; }
    private static ulong Size(FileInformation info) { return ((ulong)info.SizeHigh << 32) | info.SizeLow; }
    private static long Modified(FileInformation info) {
      long ticks = ((long)(uint)info.Write.dwHighDateTime << 32) | (uint)info.Write.dwLowDateTime;
      return checked((ticks - 116444736000000000L) * 100L);
    }
    private static FileInformation Information(SafeFileHandle handle, string reason) {
      FileInformation info;
      if (!GetFileInformationByHandle(handle, out info)) throw new PublicationFailure(reason, Marshal.GetLastWin32Error());
      return info;
    }
    private static SafeFileHandle Open(string value, uint share, string reason) {
      // READ_DATA/LIST_DIRECTORY, OPEN_EXISTING, OPEN_REPARSE_POINT + BACKUP_SEMANTICS.
      // Metadata-only handles do not enforce Windows read/write/delete sharing.
      SafeFileHandle handle = CreateFileW(NativePath(value), 1U, share, IntPtr.Zero, 3U, 0x02200000U, IntPtr.Zero);
      if (handle.IsInvalid) { int error = Marshal.GetLastWin32Error(); handle.Dispose(); throw new PublicationFailure(reason, error); }
      return handle;
    }
    public void GuardDirectory(string value, string dev, string ino) {
      // No FILE_SHARE_DELETE: the destination cannot be renamed/replaced until commit ends.
      SafeFileHandle handle = Open(value, 3U, "directory-changed");
      guards.Add(handle);
      FileInformation info = Information(handle, "directory-changed");
      if ((info.Attributes & 0x10U) == 0 || (info.Attributes & 0x400U) != 0
        || info.Volume != UInt32.Parse(dev, CultureInfo.InvariantCulture) || Index(info) != UInt64.Parse(ino, CultureInfo.InvariantCulture)) throw new PublicationFailure("directory-changed", 0);
    }
    public void GuardStage(string existing, string destination, string dev, string ino, string size, string modified) {
      temporary = existing; target = destination;
      // Permit the rename, but deny new writers while the verified file is guarded.
      stage = Open(existing, 5U, "stage-changed");
      verified = Information(stage, "stage-changed");
      if ((verified.Attributes & (0x10U | 0x400U)) != 0 || verified.Volume != UInt32.Parse(dev, CultureInfo.InvariantCulture)
        || Index(verified) != UInt64.Parse(ino, CultureInfo.InvariantCulture) || Size(verified) != UInt64.Parse(size, CultureInfo.InvariantCulture)
        || Modified(verified) != Int64.Parse(modified, CultureInfo.InvariantCulture)) throw new PublicationFailure("stage-changed", 0);
    }
    public void Publish() {
      // Check the pathname again after Node's directory/cancellation check.
      using (SafeFileHandle current = Open(temporary, 5U, "stage-changed")) {
        FileInformation actual = Information(current, "stage-changed");
        if ((actual.Attributes & (0x10U | 0x400U)) != 0 || actual.Volume != verified.Volume || Index(actual) != Index(verified)
          || Size(actual) != Size(verified) || Modified(actual) != Modified(verified)) throw new PublicationFailure("stage-changed", 0);
      }
      // Same directory, flags 0: no REPLACE_EXISTING, no COPY_ALLOWED, no hardlink.
      // https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-movefileexw
      if (!MoveFileExW(NativePath(temporary), NativePath(target), 0U)) throw new PublicationFailure("native-error", Marshal.GetLastWin32Error());
      using (SafeFileHandle published = Open(target, 5U, "stage-changed")) {
        FileInformation actual = Information(published, "stage-changed");
        if ((actual.Attributes & (0x10U | 0x400U)) != 0 || actual.Volume != verified.Volume || Index(actual) != Index(verified)
          || Size(actual) != Size(verified) || Modified(actual) != Modified(verified)) throw new PublicationFailure("stage-changed", 0);
      }
    }
    public void Dispose() {
      if (stage != null) stage.Dispose();
      for (int i = guards.Count - 1; i >= 0; --i) guards[i].Dispose();
    }
  }
}
'@

$publication = $null
try {
  Add-Type -TypeDefinition $source -Language CSharp
  $request = [Console]::ReadLine() | ConvertFrom-Json
  $publication = New-Object AWIW.DownloadPublication
  foreach ($entry in $request.directories) { $publication.GuardDirectory([string]$entry.path, [string]$entry.dev, [string]$entry.ino) }
  $publication.GuardStage([string]$request.temporary, [string]$request.target, [string]$request.identity.dev, [string]$request.identity.ino, [string]$request.identity.size, [string]$request.identity.mtimeNs)
  [Console]::WriteLine('{"ready":true}')
  $command = [Console]::ReadLine() | ConvertFrom-Json
  if ($command.commit -ne $true) { throw 'Publication was not authorized.' }
  $publication.Publish()
  [Console]::WriteLine('{"published":true}')
} catch {
  $cause = $_.Exception
  while ($cause.InnerException) { $cause = $cause.InnerException }
  if ($cause -is [AWIW.PublicationFailure]) { $result = @{ published = $false; reason = $cause.Reason; error = $cause.NativeError } }
  else { $result = @{ published = $false; reason = 'native-error'; error = 0 } }
  [Console]::WriteLine(($result | ConvertTo-Json -Compress))
  exit 1
} finally {
  if ($publication) { $publication.Dispose() }
}
