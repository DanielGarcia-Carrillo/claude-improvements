// StyleX's Vite adapter reads the root Babel config, but it does not request
// source maps itself. Keep its original TSX locations in coverage builds.
module.exports = function (api) {
  const stylexCoverage = api.caller(
    (caller) => caller?.name === '@stylexjs/unplugin' && process.env.COVERAGE_BUILD === '1',
  )
  return stylexCoverage ? { sourceMaps: true } : {}
}
