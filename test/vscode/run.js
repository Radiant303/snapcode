const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'snapcode-test-'))
const root = path.resolve(__dirname, '../..')
const env = {
  ...process.env,
  SNAPCODE_ROOT: root,
  SNAPCODE_SUITE: path.join(__dirname, 'suite.js'),
  SNAPCODE_PROFILE: path.join(temp, 'profile'),
  SNAPCODE_EXTENSIONS: path.join(temp, 'extensions'),
  SNAPCODE_RESULT: path.join(temp, 'result.txt')
}

// Use the platform shell for code.cmd, keeping paths out of the command string.
function variable(name) {
  return process.platform === 'win32' ? `"%${name}%"` : `"$${name}"`
}

try {
  const launch = spawnSync([
    'code --new-window --wait --disable-extensions --skip-welcome --skip-release-notes --verbose --disable-updates',
    `--user-data-dir=${variable('SNAPCODE_PROFILE')}`,
    `--extensions-dir=${variable('SNAPCODE_EXTENSIONS')}`,
    `--extensionDevelopmentPath=${variable('SNAPCODE_ROOT')}`,
    `--extensionTestsPath=${variable('SNAPCODE_SUITE')}`
  ].join(' '), { env, shell: true, encoding: 'utf8', timeout: 90000, maxBuffer: 8 * 1024 * 1024 })

  // The CLI can exit successfully even when the extension host failed.
  if (launch.error) throw launch.error
  if (!fs.existsSync(env.SNAPCODE_RESULT)) {
    const details = (launch.stdout + launch.stderr).slice(-4000)
    throw new Error(`VS Code did not finish the smoke test.\n${details}`)
  }
  const result = fs.readFileSync(env.SNAPCODE_RESULT, 'utf8')
  if (!result.startsWith('PASS ')) throw new Error(result)
  if (launch.status !== 0) throw new Error(`VS Code exited with status ${launch.status}`)
  console.log(result)
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10 })
}
