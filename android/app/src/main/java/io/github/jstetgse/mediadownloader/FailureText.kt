package io.github.jstetgse.mediadownloader

private val sensitiveErrorDetails = Regex(
    """[a-z][a-z0-9+.-]*://|(?:^|[\s"'(=])(?:/|[a-z]:[\\/]|\\\\)|\b(?:authorization|cookie|password|passwd|token|secret|api[-_ ]?key)\s*[:=]|\bbearer\s+""",
    RegexOption.IGNORE_CASE,
)

internal fun safeFailureText(message: String?, fallback: String, limit: Int = 500): String =
    message?.trim()?.takeIf { it.isNotEmpty() && !sensitiveErrorDetails.containsMatchIn(it) }?.take(limit) ?: fallback
