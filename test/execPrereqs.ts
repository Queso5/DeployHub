import { spawnSync } from 'child_process'

/**
 * When REQUIRE_EXEC_TESTS=1 (ubuntu CI), fail the run if bash/tar are missing
 * so exec suites cannot pass as all-skipped.
 */
if (process.env.REQUIRE_EXEC_TESTS === '1' && process.platform !== 'win32') {
  const missing: string[] = []
  for (const cmd of ['bash', 'tar']) {
    const r = spawnSync(cmd, ['--version'], { encoding: 'utf8' })
    if (r.status !== 0) missing.push(cmd)
  }
  if (missing.length) {
    throw new Error(
      `REQUIRE_EXEC_TESTS: missing prerequisites: ${missing.join(', ')} (install on ubuntu-latest runner)`
    )
  }
}