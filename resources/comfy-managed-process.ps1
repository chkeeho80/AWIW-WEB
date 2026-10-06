param(
    [Parameter(Mandatory = $true)]
    [string]$Payload
)

$ErrorActionPreference = 'Stop'

# This file supervises one reviewed executable. It never evaluates a command
# string and never changes machine configuration or environment variables.
# https://learn.microsoft.com/windows/win32/procthread/job-objects
# https://learn.microsoft.com/cpp/c-language/parsing-c-command-line-arguments
$source = @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public sealed class AWIWManagedProcess
{
    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimitInformation
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IOCounters
    {
        public ulong ReadOperationCount;
        public ulong WriteOperationCount;
        public ulong OtherOperationCount;
        public ulong ReadTransferCount;
        public ulong WriteTransferCount;
        public ulong OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimitInformation
    {
        public BasicLimitInformation BasicLimitInformation;
        public IOCounters IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, string name);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetInformationJobObject(IntPtr job, int informationClass,
        ref ExtendedLimitInformation information, uint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr handle);

    private const uint KillOnJobClose = 0x00002000;
    private readonly object gate = new object();
    private IntPtr job = IntPtr.Zero;
    private bool parentClosed;

    // Always quote an argument. Before a literal quote, double all preceding
    // backslashes and add one escape; before the closing quote, double trailing
    // backslashes. This is CRT argv quoting, not shell escaping.
    private static string QuoteArgument(string argument)
    {
        if (argument == null || argument.IndexOf('\0') >= 0)
            throw new ArgumentException("Arguments must be strings without NUL characters.");
        StringBuilder result = new StringBuilder();
        result.Append('"');
        int backslashes = 0;
        foreach (char character in argument)
        {
            if (character == '\\') { backslashes++; continue; }
            if (character == '"') result.Append('\\', backslashes * 2 + 1);
            else result.Append('\\', backslashes);
            backslashes = 0;
            result.Append(character);
        }
        result.Append('\\', backslashes * 2);
        result.Append('"');
        return result.ToString();
    }

    private void CloseJob()
    {
        lock (gate)
        {
            if (job != IntPtr.Zero)
            {
                IntPtr handle = job;
                job = IntPtr.Zero;
                CloseHandle(handle);
            }
        }
    }

    private void WatchParent()
    {
        try { while (Console.In.Read() != -1) { } }
        catch (IOException) { }
        finally
        {
            lock (gate) { parentClosed = true; CloseJob(); }
        }
    }

    private static Thread Pump(Stream input, Stream output)
    {
        Thread thread = new Thread(delegate()
        {
            try
            {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    output.Write(buffer, 0, count);
                    output.Flush();
                }
            }
            catch (IOException) { }
            catch (ObjectDisposedException) { }
        });
        thread.IsBackground = true;
        thread.Start();
        return thread;
    }

    public static int Run(string executable, string[] arguments, string cwd)
    {
        return new AWIWManagedProcess().RunOwned(executable, arguments, cwd);
    }

    private int RunOwned(string executable, string[] arguments, string cwd)
    {
        if (String.IsNullOrWhiteSpace(executable) || executable.IndexOf('\0') >= 0 ||
            String.IsNullOrWhiteSpace(cwd) || !Path.IsPathRooted(cwd) || cwd.IndexOf('\0') >= 0)
            throw new ArgumentException("Provide an executable and an absolute working directory.");
        StringBuilder commandArguments = new StringBuilder();
        foreach (string argument in arguments)
        {
            if (commandArguments.Length > 0) commandArguments.Append(' ');
            commandArguments.Append(QuoteArgument(argument));
        }

        Process child = new Process();
        Thread stdout = null, stderr = null;
        bool started = false;
        try
        {
            job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
            ExtendedLimitInformation limits = new ExtendedLimitInformation();
            limits.BasicLimitInformation.LimitFlags = KillOnJobClose;
            if (!SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(typeof(ExtendedLimitInformation))))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            child.StartInfo = new ProcessStartInfo();
            child.StartInfo.FileName = executable;
            child.StartInfo.Arguments = commandArguments.ToString();
            child.StartInfo.WorkingDirectory = cwd;
            child.StartInfo.UseShellExecute = false;
            child.StartInfo.CreateNoWindow = true;
            child.StartInfo.RedirectStandardInput = true;
            child.StartInfo.RedirectStandardOutput = true;
            child.StartInfo.RedirectStandardError = true;

            Thread parent = new Thread(WatchParent);
            parent.IsBackground = true;
            parent.Start();
            lock (gate)
            {
                if (parentClosed) throw new IOException("The installer parent pipe is closed.");
                started = child.Start();
                if (!started) throw new IOException("The installation command did not start.");
                if (!AssignProcessToJobObject(job, child.Handle))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            child.StandardInput.Close();
            stdout = Pump(child.StandardOutput.BaseStream, Console.OpenStandardOutput());
            stderr = Pump(child.StandardError.BaseStream, Console.OpenStandardError());
            child.WaitForExit();
            return child.ExitCode;
        }
        finally
        {
            // Closing the sole non-inherited job handle also terminates any
            // descendants still alive after the direct command has exited.
            CloseJob();
            if (started)
            {
                try { if (!child.HasExited) { child.Kill(); child.WaitForExit(5000); } }
                catch (InvalidOperationException) { }
                catch (Win32Exception) { }
            }
            if (stdout != null) stdout.Join(5000);
            if (stderr != null) stderr.Join(5000);
            child.Dispose();
        }
    }
}
'@

try {
    $decoded = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($Payload))
    $request = $decoded | ConvertFrom-Json
    if ($null -eq $request -or $request -is [System.Array] -or
        $request.executable -isnot [string] -or $request.cwd -isnot [string] -or
        $request.args -isnot [System.Array]) {
        throw 'Provide executable, args and cwd in the installation payload.'
    }
    foreach ($argument in $request.args) {
        if ($argument -isnot [string]) { throw 'Installation arguments must be strings.' }
    }
    Add-Type -TypeDefinition $source -Language CSharp
    $exitCode = [AWIWManagedProcess]::Run($request.executable, [string[]]$request.args, $request.cwd)
    exit $exitCode
}
catch {
    [System.Console]::Error.WriteLine('AWIW installer process: ' + $_.Exception.Message)
    exit 125
}
