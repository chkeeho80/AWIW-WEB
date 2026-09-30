using System;
using System.IO;
using System.Runtime.InteropServices;

// API contracts: IFileOperation::SetOperationFlags and
// IFileOperationProgressSink::PreDeleteItem (Microsoft Learn).
public static class AwiwRecycle {
    [DllImport("shell32.dll", CharSet=CharSet.Unicode, PreserveSig=false)]
    static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, out IntPtr item);

    public static void File(string path) {
        if (!Path.IsPathRooted(path) || !System.IO.File.Exists(path)) throw new IOException("The reviewed file is no longer available.");
        var attributes=System.IO.File.GetAttributes(path);
        if ((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0) throw new IOException("Only regular files can be recycled.");
        IntPtr item=IntPtr.Zero; IFileOperation operation=null;
        try {
            Guid iid=new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");
            SHCreateItemFromParsingName(path,IntPtr.Zero,ref iid,out item);
            operation=(IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3AD05575-8857-4850-9277-11B85BDB8E09")));
            // Recycle, fail early, no dialogs, no connected companion files.
            operation.SetOperationFlags(0x00000040u | 0x00080000u | 0x00100000u | 0x00000400u | 0x00000004u | 0x00000010u | 0x00002000u);
            var sink=new RecycleSink();
            operation.DeleteItem(item,sink);
            operation.PerformOperations();
            bool aborted;operation.GetAnyOperationsAborted(out aborted);
            if(aborted || !sink.Recycled) throw new IOException("Windows could not confirm moving the file to the Recycle Bin.");
        } finally {
            if(item!=IntPtr.Zero)Marshal.Release(item);
            if(operation!=null)Marshal.FinalReleaseComObject(operation);
        }
    }
}

[ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileOperation {
    void Advise(IFileOperationProgressSink sink,out uint cookie);
    void Unadvise(uint cookie);
    void SetOperationFlags(uint flags);
    void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)]string message);
    void SetProgressDialog(IntPtr dialog);
    void SetProperties(IntPtr changes);
    void SetOwnerWindow(IntPtr window);
    void ApplyPropertiesToItem(IntPtr item);
    void ApplyPropertiesToItems(IntPtr items);
    void RenameItem(IntPtr item,[MarshalAs(UnmanagedType.LPWStr)]string name,IFileOperationProgressSink sink);
    void RenameItems(IntPtr items,[MarshalAs(UnmanagedType.LPWStr)]string name);
    void MoveItem(IntPtr item,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name,IFileOperationProgressSink sink);
    void MoveItems(IntPtr items,IntPtr destination);
    void CopyItem(IntPtr item,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name,IFileOperationProgressSink sink);
    void CopyItems(IntPtr items,IntPtr destination);
    void DeleteItem(IntPtr item,IFileOperationProgressSink sink);
    void DeleteItems(IntPtr items);
    void NewItem(IntPtr destination,uint attributes,[MarshalAs(UnmanagedType.LPWStr)]string name,[MarshalAs(UnmanagedType.LPWStr)]string template,IFileOperationProgressSink sink);
    void PerformOperations();
    void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)]out bool aborted);
}

[ComVisible(true), Guid("04B0F1A7-9490-44BC-96E1-4296A31252E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileOperationProgressSink {
    [PreserveSig]int StartOperations();
    [PreserveSig]int FinishOperations(int result);
    [PreserveSig]int PreRenameItem(uint flags,IntPtr item,[MarshalAs(UnmanagedType.LPWStr)]string name);
    [PreserveSig]int PostRenameItem(uint flags,IntPtr item,[MarshalAs(UnmanagedType.LPWStr)]string name,int result,IntPtr created);
    [PreserveSig]int PreMoveItem(uint flags,IntPtr item,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name);
    [PreserveSig]int PostMoveItem(uint flags,IntPtr item,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name,int result,IntPtr created);
    [PreserveSig]int PreCopyItem(uint flags,IntPtr item,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name);
    [PreserveSig]int PostCopyItem(uint flags,IntPtr item,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name,int result,IntPtr created);
    [PreserveSig]int PreDeleteItem(uint flags,IntPtr item);
    [PreserveSig]int PostDeleteItem(uint flags,IntPtr item,int result,IntPtr created);
    [PreserveSig]int PreNewItem(uint flags,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name);
    [PreserveSig]int PostNewItem(uint flags,IntPtr destination,[MarshalAs(UnmanagedType.LPWStr)]string name,[MarshalAs(UnmanagedType.LPWStr)]string template,uint attributes,int result,IntPtr created);
    [PreserveSig]int UpdateProgress(uint total,uint completed);
    [PreserveSig]int ResetTimer();
    [PreserveSig]int PauseTimer();
    [PreserveSig]int ResumeTimer();
}

[ComVisible(true),ClassInterface(ClassInterfaceType.None)]
public class RecycleSink : IFileOperationProgressSink {
    const int Abort=unchecked((int)0x80004004);
    public bool Recycled;
    public int PreDeleteItem(uint flags,IntPtr item){return (flags & 0x80u)!=0?0:Abort;}
    public int PostDeleteItem(uint flags,IntPtr item,int result,IntPtr created){Recycled=result>=0 && created!=IntPtr.Zero;return result;}
    public int StartOperations(){return 0;} public int FinishOperations(int result){return result;}
    public int PreRenameItem(uint f,IntPtr i,string n){return Abort;} public int PostRenameItem(uint f,IntPtr i,string n,int r,IntPtr c){return r;}
    public int PreMoveItem(uint f,IntPtr i,IntPtr d,string n){return Abort;} public int PostMoveItem(uint f,IntPtr i,IntPtr d,string n,int r,IntPtr c){return r;}
    public int PreCopyItem(uint f,IntPtr i,IntPtr d,string n){return Abort;} public int PostCopyItem(uint f,IntPtr i,IntPtr d,string n,int r,IntPtr c){return r;}
    public int PreNewItem(uint f,IntPtr d,string n){return Abort;} public int PostNewItem(uint f,IntPtr d,string n,string t,uint a,int r,IntPtr c){return r;}
    public int UpdateProgress(uint t,uint c){return 0;} public int ResetTimer(){return 0;} public int PauseTimer(){return 0;} public int ResumeTimer(){return 0;}
}
