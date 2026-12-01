'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');

// Encrypts text for the current Windows user (DPAPI). Only that user on this machine can decrypt it.
const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const commands = {
  encrypt: '$bytes = [Text.Encoding]::UTF8.GetBytes($value); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes, $null, "CurrentUser")))',
  decrypt: '$bytes = [Convert]::FromBase64String($value); [Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, "CurrentUser")))',
};

function protect(operation, input, failure = 'O Windows não conseguiu acessar as credenciais deste usuário.') {
  return new Promise((resolve, reject) => {
    const command = '$ErrorActionPreference = "Stop"; Add-Type -AssemblyName System.Security; ' +
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $value = [Console]::In.ReadToEnd(); ' + commands[operation];
    const encoded = Buffer.from(command, 'utf16le').toString('base64');
    const child = execFile(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      // PowerShell can take over 10 s to start while live captures and renders keep the CPU busy.
      { windowsHide: true, timeout: 30000 }, (error, stdout) => {
        if (error) reject(new Error(failure));
        else resolve(stdout.trim());
      });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

module.exports = { protect };
