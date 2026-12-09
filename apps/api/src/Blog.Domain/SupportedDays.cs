namespace Blog.Domain;

/// <summary>
/// The window of days a filter may name: far beyond any data, far from where date arithmetic overflows. A filter
/// of 9999-12-31 plus one day would throw, so it is a 400 and never a 500.
/// </summary>
public static class SupportedDays
{
    public static readonly DateOnly First = new(1970, 1, 1);

    public static readonly DateOnly Last = new(2100, 12, 31);

    /// <exception cref="DomainException">With <paramref name="key"/>, if the day is outside the supported window.</exception>
    public static DateOnly Check(DateOnly day, string key) =>
        day >= First && day <= Last ? day : throw new DomainException(key);
}
