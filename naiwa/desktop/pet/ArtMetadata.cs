using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;

namespace NaiwaDesktop;

// The original asset decoders consume numeric CLR values and ArrayList coordinates.
internal static class ArtMetadata
{
    internal static Dictionary<string, object> Read(string text)
    {
        if (text.Length > 1_048_576) throw new InvalidDataException();
        using var document = JsonDocument.Parse(text, new JsonDocumentOptions { MaxDepth = 12 });
        return (Dictionary<string, object>) ConvertElement(document.RootElement);
    }

    private static object ConvertElement(JsonElement item)
    {
        switch (item.ValueKind)
        {
            case JsonValueKind.Object:
                var map = new Dictionary<string, object>();
                foreach (var property in item.EnumerateObject())
                    if (!map.TryAdd(property.Name, ConvertElement(property.Value))) throw new InvalidDataException();
                return map;
            case JsonValueKind.Array:
                var array = new ArrayList();
                foreach (var value in item.EnumerateArray()) array.Add(ConvertElement(value));
                return array;
            case JsonValueKind.Number:
                if (item.TryGetInt32(out int number)) return number;
                return item.GetDouble();
            case JsonValueKind.String: return item.GetString();
            case JsonValueKind.False: return false;
            case JsonValueKind.True: return true;
            case JsonValueKind.Null: return null;
            default: throw new InvalidDataException();
        }
    }
}
