// Built into the installer only. No user profiles, SQL or credentials are touched.
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Linq;

internal static class Guard {
    static string root, backup;
    static readonly Dictionary<string,string[]> known = new Dictionary<string,string[]>();
    static readonly Dictionary<string,string> release = new Dictionary<string,string>();
    const string legacy = "sidecars/python/_internal/_sounddevice_data/portaudio-binaries/.github/";
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle handle, out Info data);
    [StructLayout(LayoutKind.Sequential)]
    struct Info {
        public uint attr, cl, ch, al, ah, wl, wh, vol, hi, lo, links, idHi, idLo;
    }
    static void Require(bool value) { if (!value) throw new IOException(); }
    static void Load(string name, Action<string,string> add) {
        using (var f = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name))) {
            string line;
            while ((line=f.ReadLine()) != null) {
                var fields=line.Split('\t');
                Require(fields.Length==2 && !fields[0].Contains("..") &&
                    !fields[0].Contains(":") && !Path.IsPathRooted(fields[0]));
                add(fields[0], fields[1]);
            }
        }
    }
    static string Safe(string dir, string relative) {
        var path=Path.GetFullPath(Path.Combine(dir,relative));
        Require(path.StartsWith(root+"\\", StringComparison.OrdinalIgnoreCase));
        for (string part=path; part!=null; part=Path.GetDirectoryName(part)) {
            try { Require((File.GetAttributes(part) & FileAttributes.ReparsePoint)==0); }
            catch (FileNotFoundException) {}
            catch (DirectoryNotFoundException) {}
        }
        return path;
    }
    static string Hash(string file) {
        using (var stream=File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
        using (var sha=SHA256.Create()) {
            Info info;
            Require(GetFileInformationByHandle(stream.SafeFileHandle,out info) && info.links==1);
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
        }
    }
    static void Prepare() {
        Require(!Directory.Exists(backup) && !File.Exists(backup));
        Require(!File.Exists(Safe(root,"naiwa-modern.exe")));
        bool upgrade=File.Exists(Safe(root,"AskPane.exe"));
        Require(new DriveInfo(Path.GetPathRoot(root)).AvailableFreeSpace > (upgrade ? 950L : 500L)*1024*1024);
        foreach (var name in release.Keys.Concat(new[]{"uninstall.exe"})) {
            string file=Safe(root,name);
            Require(!Directory.Exists(file));
            if (File.Exists(file)) Require(upgrade && known.ContainsKey(name) && known[name].Contains(Hash(file)));
            if (upgrade && known.ContainsKey(name)) Require(File.Exists(file));
        }
        if (!upgrade) return;
        // A partial or foreign installation must never be treated as RC.1.
        foreach (string name in known.Keys) {
            string file=Safe(root,name);
            Require(File.Exists(file) && known[name].Contains(Hash(file)));
        }
        Directory.CreateDirectory(backup);
        foreach (string name in known.Keys) {
            string src=Safe(root,name);
            if (name.StartsWith(legacy) || !File.Exists(src)) continue;
            string dest=Safe(backup,name);
            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            File.Copy(src,dest);
            Require(known[name].Contains(Hash(dest)));
        }
    }
    static void Finish(bool rollback) {
        if (rollback && !Directory.Exists(backup)) return;
        if (!rollback) {
            foreach (var item in release) {
                string path=Safe(root,item.Key);
                Require(File.Exists(path));
                if(item.Key=="AskPane.exe")
                    Require(System.Diagnostics.FileVersionInfo.GetVersionInfo(path).ProductVersion=="1.2.0-rc.2");
                else Require(Hash(path)==item.Value);
            }
            if (!Directory.Exists(backup)) return;
            // Only two retired upstream build files, never a wildcard or recursive deletion.
            foreach (string name in known.Keys.Where(n=>n.StartsWith(legacy))) {
                try {
                    string old=Safe(root,name);
                    if (File.Exists(old) && known[name].Contains(Hash(old))) File.Delete(old);
                } catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
            foreach (var name in new[]{legacy+"workflows",legacy.TrimEnd('/')}) {
                try { Directory.Delete(Safe(root,name),false); }
                catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
        }
        var dirs=new HashSet<string>();
        foreach (string name in known.Keys.Where(n=>!n.StartsWith(legacy))) {
            string saved=Safe(backup,name);
            if (!File.Exists(saved)) continue;
            if (rollback) {
                string target=Safe(root,name);
                string digest=Hash(saved);
                Require(known[name].Contains(digest));
                if (!File.Exists(target) || Hash(target)!=digest) {
                    File.Copy(saved,target,true);
                    Require(Hash(target)==digest);
                }
            }
            for (string d=Path.GetDirectoryName(saved); d!=root; d=Path.GetDirectoryName(d)) dirs.Add(d);
        }
        foreach (string name in known.Keys.Where(n=>!n.StartsWith(legacy))) {
            string saved=Safe(backup,name);
            if (File.Exists(saved) && known[name].Contains(Hash(saved))) File.Delete(saved);
        }
        foreach (string d in dirs.OrderByDescending(x=>x.Length)) Directory.Delete(d,false);
    }
        static void LoadKnown() {
            string probe=Safe(backup,"AskPane.exe");
            if (!File.Exists(probe)) probe=Safe(root,"AskPane.exe");
            string current=File.Exists(probe) ? Hash(probe) : null;
            foreach (var name in new[]{"known","known_rc2","known_rc3","known_rc4","known_rc120_1"}) {
                if (Assembly.GetExecutingAssembly().GetManifestResourceStream(name)==null) continue;
                var candidate=new Dictionary<string,string[]>();
                Load(name,(n,h)=>candidate.Add(n,h.Split(',')));
                if (current!=null && candidate.ContainsKey("AskPane.exe") && candidate["AskPane.exe"].Contains(current)) {
                    foreach (var kv in candidate) known.Add(kv.Key,kv.Value);
                    return;
                }
            }
            Load("known",(n,h)=>known.Add(n,h.Split(',')));
        }
        static int Main(string[] args) {
        try {
            Require(args.Length==2);
            root=Path.GetFullPath(args[1]).TrimEnd('\\');
            Require(root.Length>3 && !root.StartsWith("\\") && Directory.Exists(root));
            backup=Safe(root,".naiwa-upgrade-1.2.0-rc2");
            LoadKnown();
            Load("release",(n,h)=>release.Add(n,h));
            if(args[0]=="prepare") Prepare();
            else if(args[0]=="commit") Finish(false);
            else if(args[0]=="restore") Finish(true);
            else return 2;
            return 0;
        } catch(Exception) { return 1; }
    }
}
