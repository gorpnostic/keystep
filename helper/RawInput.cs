// keystep-input: reads keyboard + mouse through Windows Raw Input (RIDEV_INPUTSINK) and prints one line per event
// to stdout. Passive: it only listens, like NohBoard/OBS/Discord do. Nothing is hooked, injected or blocked.
//
// Lines (t = milliseconds since start, from the high-resolution counter):
//   k <t> <vk> <1|0>        key down/up. vk is a Windows virtual-key code with left/right resolved (160 = LShift...)
//   b <t> <btn> <1|0>       mouse button: 0 left, 1 right, 2 middle, 3 back (X1), 4 forward (X2)
//   w <t> <+1|-1>           wheel: +1 away from you (up), -1 toward you (down)
//   m <t> <dx> <dy>         mouse movement, raw counts, summed over at most ~4 ms
// Exits when stdin closes (the app quit).
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class RawInputMain
{
    const int WM_INPUT = 0x00FF;
    const int RID_INPUT = 0x10000003;
    const int RIM_TYPEMOUSE = 0, RIM_TYPEKEYBOARD = 1;
    const int RIDEV_INPUTSINK = 0x00000100;
    const ushort RI_KEY_BREAK = 1, RI_KEY_E0 = 2;
    const ushort MOUSE_MOVE_ABSOLUTE = 1;

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUTDEVICE { public ushort UsagePage, Usage; public int Flags; public IntPtr Target; }

    [StructLayout(LayoutKind.Sequential)]
    struct RAWINPUTHEADER { public int Type, Size; public IntPtr Device, wParam; }

    [StructLayout(LayoutKind.Explicit)]
    struct RAWMOUSE
    {
        [FieldOffset(0)] public ushort Flags;
        [FieldOffset(4)] public ushort ButtonFlags;
        [FieldOffset(6)] public short ButtonData;
        [FieldOffset(8)] public uint RawButtons;
        [FieldOffset(12)] public int LastX;
        [FieldOffset(16)] public int LastY;
        [FieldOffset(20)] public uint Extra;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct RAWKEYBOARD { public ushort MakeCode, Flags, Reserved, VKey; public uint Message, Extra; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, int count, int size);
    [DllImport("user32.dll")]
    static extern int GetRawInputData(IntPtr hRaw, int cmd, IntPtr data, ref int size, int headerSize);

    static readonly Stopwatch clock = Stopwatch.StartNew();
    static double Now() { return clock.ElapsedTicks * 1000.0 / Stopwatch.Frequency; }

    static readonly StringBuilder outBuf = new StringBuilder();
    static readonly object outLock = new object();
    static void Emit(string line) { lock (outLock) outBuf.Append(line).Append('\n'); }

    // mouse movement is summed and flushed every ~4 ms so a 1000-8000 Hz mouse doesn't flood the pipe
    static int accX, accY; static double accT = -1;

    sealed class Sink : NativeWindow
    {
        readonly int hdr = Marshal.SizeOf(typeof(RAWINPUTHEADER));
        IntPtr buf = Marshal.AllocHGlobal(256); int bufSize = 256;

        public Sink()
        {
            var cp = new CreateParams { Caption = "keystep-input", Parent = new IntPtr(-3) }; // HWND_MESSAGE
            CreateHandle(cp);
            var devs = new[] {
                new RAWINPUTDEVICE { UsagePage = 1, Usage = 6, Flags = RIDEV_INPUTSINK, Target = Handle }, // keyboard
                new RAWINPUTDEVICE { UsagePage = 1, Usage = 2, Flags = RIDEV_INPUTSINK, Target = Handle }, // mouse
            };
            if (!RegisterRawInputDevices(devs, devs.Length, Marshal.SizeOf(typeof(RAWINPUTDEVICE))))
                Emit("e register-failed " + Marshal.GetLastWin32Error());
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_INPUT) { try { Read(m.LParam); } catch { } }
            base.WndProc(ref m);
        }

        void Read(IntPtr hRaw)
        {
            int size = 0;
            GetRawInputData(hRaw, RID_INPUT, IntPtr.Zero, ref size, hdr);
            if (size > bufSize) { Marshal.FreeHGlobal(buf); buf = Marshal.AllocHGlobal(size); bufSize = size; }
            if (GetRawInputData(hRaw, RID_INPUT, buf, ref size, hdr) != size) return;
            var h = (RAWINPUTHEADER)Marshal.PtrToStructure(buf, typeof(RAWINPUTHEADER));
            IntPtr body = new IntPtr(buf.ToInt64() + hdr);
            double t = Now();
            if (h.Type == RIM_TYPEKEYBOARD) Key((RAWKEYBOARD)Marshal.PtrToStructure(body, typeof(RAWKEYBOARD)), t);
            else if (h.Type == RIM_TYPEMOUSE) Mouse((RAWMOUSE)Marshal.PtrToStructure(body, typeof(RAWMOUSE)), t);
        }

        static void Key(RAWKEYBOARD k, double t)
        {
            int vk = k.VKey;
            if (vk == 0 || vk == 0xFF) return; // fake keys some keyboards send around Pause/PrtSc
            bool e0 = (k.Flags & RI_KEY_E0) != 0;
            if (vk == 0x10) vk = k.MakeCode == 0x36 ? 0xA1 : 0xA0;      // shift -> L/R
            else if (vk == 0x11) vk = e0 ? 0xA3 : 0xA2;                // ctrl  -> L/R
            else if (vk == 0x12) vk = e0 ? 0xA5 : 0xA4;                // alt   -> L/R
            else if (vk == 0x0D && e0) vk = 0x6C;                      // numpad enter (VK_SEPARATOR slot)
            bool down = (k.Flags & RI_KEY_BREAK) == 0;
            Emit("k " + T(t) + " " + vk + (down ? " 1" : " 0"));
        }

        static void Mouse(RAWMOUSE r, double t)
        {
            ushort f = r.ButtonFlags;
            if (f != 0)
            {
                if ((f & 0x0001) != 0) Emit("b " + T(t) + " 0 1"); if ((f & 0x0002) != 0) Emit("b " + T(t) + " 0 0");
                if ((f & 0x0004) != 0) Emit("b " + T(t) + " 1 1"); if ((f & 0x0008) != 0) Emit("b " + T(t) + " 1 0");
                if ((f & 0x0010) != 0) Emit("b " + T(t) + " 2 1"); if ((f & 0x0020) != 0) Emit("b " + T(t) + " 2 0");
                if ((f & 0x0040) != 0) Emit("b " + T(t) + " 3 1"); if ((f & 0x0080) != 0) Emit("b " + T(t) + " 3 0");
                if ((f & 0x0100) != 0) Emit("b " + T(t) + " 4 1"); if ((f & 0x0200) != 0) Emit("b " + T(t) + " 4 0");
                if ((f & 0x0400) != 0 && r.ButtonData != 0) Emit("w " + T(t) + (r.ButtonData > 0 ? " 1" : " -1"));
            }
            if ((r.Flags & MOUSE_MOVE_ABSOLUTE) == 0 && (r.LastX != 0 || r.LastY != 0))
            {
                lock (outLock) { if (accT < 0) accT = t; accX += r.LastX; accY += r.LastY; }
            }
        }
    }

    static string T(double t) { return t.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture); }

    [STAThread]
    static void Main()
    {
        var stdout = new System.IO.StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false };
        // writer thread: flush every 4 ms (mouse movement summed into one line per flush)
        var writer = new Thread(() =>
        {
            while (true)
            {
                Thread.Sleep(4);
                string chunk = null;
                lock (outLock)
                {
                    if (accT >= 0) { outBuf.Append("m ").Append(T(accT)).Append(' ').Append(accX).Append(' ').Append(accY).Append('\n'); accX = accY = 0; accT = -1; }
                    if (outBuf.Length > 0) { chunk = outBuf.ToString(); outBuf.Clear(); }
                }
                if (chunk != null) { try { stdout.Write(chunk); stdout.Flush(); } catch { Environment.Exit(0); } }
            }
        }) { IsBackground = true };
        writer.Start();
        // quit when the parent closes our stdin
        new Thread(() => { try { while (Console.In.Read() >= 0) { } } catch { } Environment.Exit(0); }) { IsBackground = true }.Start();
        Emit("r " + T(Now()));
        var sink = new Sink();
        Application.Run();
    }
}
