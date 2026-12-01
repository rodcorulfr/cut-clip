using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class CutClipLauncher
{
    [STAThread]
    private static int Main()
    {
        var directory = AppDomain.CurrentDomain.BaseDirectory;
        if (!File.Exists(Path.Combine(directory, "src", "server.cjs")))
            return Error("Mantenha o executável na mesma pasta dos arquivos do Cut Clip.");

        try
        {
            var node = FindNode(directory);
            if (node == null)
                return Error("Instale o Node.js 24 LTS ou coloque node.exe na pasta .runtime do Cut Clip.");

            using (var server = Process.Start(HiddenProcess(node, "src\\server.cjs --open", directory)))
            {
                if (server.WaitForExit(2000) && server.ExitCode != 0)
                    return Error("O servidor local do Cut Clip não conseguiu iniciar. Confira se o acesso à pasta e às portas locais está disponível.");
            }
            return 0;
        }
        catch (Win32Exception error)
        {
            return Error("Não foi possível abrir o Cut Clip.\n\n" + error.Message);
        }
    }

    private static string FindNode(string directory)
    {
        var installed = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var candidates = new[] {
            Path.Combine(directory, ".runtime", "node.exe"),
            Path.Combine(installed, "nodejs", "node.exe"),
            "node.exe"
        };
        foreach (var candidate in candidates)
        {
            if (Path.IsPathRooted(candidate) && !File.Exists(candidate))
                continue;

            try
            {
                const string check = "-e \"process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)\"";
                using (var node = Process.Start(HiddenProcess(candidate, check, directory)))
                {
                    if (node.WaitForExit(5000) && node.ExitCode == 0)
                        return candidate;
                    if (!node.HasExited)
                        node.Kill();
                }
            }
            catch (Win32Exception)
            {
                // Try the next Node installation.
            }
        }
        return null;
    }

    private static ProcessStartInfo HiddenProcess(string executable, string arguments, string directory)
    {
        return new ProcessStartInfo(executable, arguments)
        {
            WorkingDirectory = directory,
            UseShellExecute = false,
            CreateNoWindow = true
        };
    }

    private static int Error(string message)
    {
        MessageBox.Show(message, "Cut Clip", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }
}
