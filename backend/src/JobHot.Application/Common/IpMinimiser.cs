using System.Net;
using System.Net.Sockets;

namespace JobHot.Application.Common;

/// <summary>
/// SEC-20: what is stored of a sender's address. The network part is enough to see that a flood comes from one place; the host part is
/// dropped before anything is written (IPv4 keeps /24, IPv6 keeps /48). Rate limiting keeps using the full address, in memory only.
/// </summary>
public static class IpMinimiser
{
    public static string? Minimise(string? ip)
    {
        if (!IPAddress.TryParse(ip, out var address)) return null;
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var bytes = address.GetAddressBytes();
        var keep = address.AddressFamily == AddressFamily.InterNetwork ? 3 : 6;
        Array.Clear(bytes, keep, bytes.Length - keep);
        return new IPAddress(bytes).ToString();
    }
}
