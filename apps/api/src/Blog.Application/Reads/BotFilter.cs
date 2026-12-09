using System.Text.RegularExpressions;

namespace Blog.Application.Reads;

/// <summary>
/// Decides whether a visit is a machine, from the User-Agent alone (nothing else about the visitor is looked at). The
/// counter is a beacon fired by a script after the page has been on screen for a while, so most crawlers never reach it;
/// this catches the ones that run scripts (headless browsers, link previewers, monitors, HTTP libraries).
/// </summary>
public static partial class BotFilter
{
    [GeneratedRegex(
        "bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|uptime|python|curl|wget|httpclient|http-client|java/|go-http|okhttp|axios|node-fetch|scrapy|phantom|selenium|puppeteer|playwright",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
        250)]
    private static partial Regex Machine();

    /// <summary>A browser always sends a User-Agent: none, or an absurdly long one, is not a visitor.</summary>
    public static bool IsBot(string? userAgent)
    {
        if (string.IsNullOrWhiteSpace(userAgent) || userAgent.Length > 512)
        {
            return true;
        }

        try
        {
            return Machine().IsMatch(userAgent);
        }
        catch (RegexMatchTimeoutException)
        {
            return true;
        }
    }
}
