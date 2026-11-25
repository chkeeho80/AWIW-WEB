using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.IO;
using Microsoft.Win32.SafeHandles;

// Windows starts Blender with a capability-free AppContainer token. The parent owns the job
// handle so closing the worker (including cancellation) also closes every descendant.
public static class BlenderAppContainer {
    [StructLayout(LayoutKind.Sequential)] struct Startup {
        public int size; public IntPtr reserved, desktop, title;
        public int x,y,xSize,ySize,xChars,yChars,fill,flags; public short show,reservedSize;
        public IntPtr reservedBytes, stdin, stdout, stderr, attributes;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process,thread; public int pid,tid; }
    [StructLayout(LayoutKind.Sequential)] struct FileInfoNative {
        public uint attributes; public System.Runtime.InteropServices.ComTypes.FILETIME creation,access,write;
        public uint volume,sizeHigh,sizeLow,links,indexHigh,indexLow;
    }
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle handle,out FileInfoNative info);
    public static long CopyOutput(string source,string target,long remaining) {
        using(var file=new FileStream(source,FileMode.Open,FileAccess.Read,FileShare.Read)){
            FileInfoNative info;Check(GetFileInformationByHandle(file.SafeFileHandle,out info));
            if(info.links!=1 || file.Length>remaining)throw new IOException("Unexpected Blender output size or link.");
            using(var dest=new FileStream(target,FileMode.CreateNew,FileAccess.Write,FileShare.None)){file.CopyTo(dest);}
            return file.Length;
        }
    }
    [StructLayout(LayoutKind.Sequential)] struct Capabilities { public IntPtr sid, list; public int count, reserved; }
    [StructLayout(LayoutKind.Sequential)] struct JobLimits {
        public long processTime, jobTime; public uint flags;
        public UIntPtr minWorkingSet,maxWorkingSet; public uint activeLimit; public UIntPtr affinity;
        public uint priority,scheduling; public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes;
        public UIntPtr processMem,jobMem,peakProcess,peakJob;
    }
    [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int DeriveAppContainerSidFromAppContainerName(string name,out IntPtr sid);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,int count,out IntPtr sid);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string name);
    [DllImport("userenv.dll",CharSet=CharSet.Unicode)] static extern int GetAppContainerFolderPath(string sid,out IntPtr path);
    public static string Storage(string sid){IntPtr p;Marshal.ThrowExceptionForHR(GetAppContainerFolderPath(sid,out p));try{return Marshal.PtrToStringUni(p);}finally{Marshal.FreeCoTaskMem(p);}}
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr key,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
    [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcess(string exe,StringBuilder args,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref Startup startup,out ProcessInfo pi);
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attr,IntPtr name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref JobLimits info,int size);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr handle,out uint code);
    [StructLayout(LayoutKind.Sequential)] struct JobUsage {
        public long user,kernel,periodUser,periodKernel; public uint faults,total,active,terminated;
    }
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint exitCode);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int kind,out JobUsage usage,int size,IntPtr returned);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    static void Check(bool ok){if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error());}
    static IntPtr Sid(string name){IntPtr sid;Marshal.ThrowExceptionForHR(DeriveAppContainerSidFromAppContainerName(name,out sid));return sid;}
    public static string Create(string name){IntPtr p;Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name,name,"AWIW Blender job",IntPtr.Zero,0,out p));try{return new SecurityIdentifier(p).Value;}finally{FreeSid(p);}}
    public static uint Run(string name,string exe,string args,string cwd,string[] environment){
        var sid=Sid(name);var job=CreateJobObject(IntPtr.Zero,IntPtr.Zero);
        IntPtr list=IntPtr.Zero,cap=IntPtr.Zero,jobValue=IntPtr.Zero,env=IntPtr.Zero;var pi=new ProcessInfo();bool initialized=false;
        try{
            Check(job!=IntPtr.Zero);
            var limits=new JobLimits{flags=0x2000}; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            Check(SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(typeof(JobLimits))));
            var size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref size);
            list=Marshal.AllocHGlobal(size);Check(InitializeProcThreadAttributeList(list,2,0,ref size));initialized=true;
            var caps=new Capabilities{sid=sid};int bytes=Marshal.SizeOf(typeof(Capabilities));cap=Marshal.AllocHGlobal(bytes);Marshal.StructureToPtr(caps,cap,false);
            Check(UpdateProcThreadAttribute(list,0,(IntPtr)0x20009,cap,(IntPtr)bytes,IntPtr.Zero,IntPtr.Zero));
            jobValue=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobValue,job);
            Check(UpdateProcThreadAttribute(list,0,(IntPtr)0x2000D,jobValue,(IntPtr)IntPtr.Size,IntPtr.Zero,IntPtr.Zero));
            var si=new Startup{size=Marshal.SizeOf(typeof(Startup)),attributes=list};
            Array.Sort(environment,StringComparer.OrdinalIgnoreCase);
            env=Marshal.StringToHGlobalUni(String.Join("\0",environment)+"\0\0");
            Check(CreateProcess(exe,new StringBuilder(args),IntPtr.Zero,IntPtr.Zero,false,0x08080400,env,cwd,ref si,out pi));
            Check(WaitForSingleObject(pi.process,0xffffffff)==0);
            uint result;Check(GetExitCodeProcess(pi.process,out result));
            // Wait for descendants to stop before the broker inspects output file paths.
            Check(TerminateJobObject(job,0));
            for(int i=0;i<500;i++){
                JobUsage usage;Check(QueryInformationJobObject(job,1,out usage,Marshal.SizeOf(typeof(JobUsage)),IntPtr.Zero));
                if(usage.active==0)return result;
                System.Threading.Thread.Sleep(10);
            }
            throw new IOException("Blender subprocesses have not stopped.");
        }finally{
            if(pi.thread!=IntPtr.Zero)CloseHandle(pi.thread);if(pi.process!=IntPtr.Zero)CloseHandle(pi.process);
            if(job!=IntPtr.Zero)CloseHandle(job);if(initialized)DeleteProcThreadAttributeList(list);
            foreach(var p in new[]{list,cap,jobValue,env})if(p!=IntPtr.Zero)Marshal.FreeHGlobal(p);
            FreeSid(sid);
        }
    }
}
