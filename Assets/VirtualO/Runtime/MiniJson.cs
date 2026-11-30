using System;
using System.Collections.Generic;
using System.Globalization;

namespace VirtualO
{
    /// <summary>
    /// Small JSON reader for the manifest, legend and metadata inside a map.bundle.
    /// Returns Dictionary&lt;string, object&gt;, List&lt;object&gt;, string, double, bool or null.
    /// The bundle documents are simple, so this avoids a package dependency.
    /// </summary>
    public static class MiniJson
    {
        public static object Parse(string text)
        {
            var index = 0;
            var value = ParseValue(text, ref index);
            SkipWhitespace(text, ref index);
            if (index != text.Length)
                throw new FormatException($"Unexpected trailing JSON at character {index}");
            return value;
        }

        static void SkipWhitespace(string text, ref int index)
        {
            while (index < text.Length && char.IsWhiteSpace(text[index])) index++;
        }

        static object ParseValue(string text, ref int index)
        {
            SkipWhitespace(text, ref index);
            if (index >= text.Length) throw new FormatException("Unexpected end of JSON");
            switch (text[index])
            {
                case '{': return ParseObject(text, ref index);
                case '[': return ParseArray(text, ref index);
                case '"': return ParseString(text, ref index);
                case 't': Expect(text, ref index, "true"); return true;
                case 'f': Expect(text, ref index, "false"); return false;
                case 'n': Expect(text, ref index, "null"); return null;
                default: return ParseNumber(text, ref index);
            }
        }

        static Dictionary<string, object> ParseObject(string text, ref int index)
        {
            var result = new Dictionary<string, object>();
            index++;
            SkipWhitespace(text, ref index);
            if (index < text.Length && text[index] == '}') { index++; return result; }
            while (true)
            {
                SkipWhitespace(text, ref index);
                if (index >= text.Length || text[index] != '"')
                    throw new FormatException($"Expected an object key at character {index}");
                var key = ParseString(text, ref index);
                SkipWhitespace(text, ref index);
                if (index >= text.Length || text[index] != ':')
                    throw new FormatException($"Expected ':' at character {index}");
                index++;
                result[key] = ParseValue(text, ref index);
                SkipWhitespace(text, ref index);
                if (index >= text.Length) throw new FormatException("Unterminated object");
                if (text[index] == ',') { index++; continue; }
                if (text[index] == '}') { index++; return result; }
                throw new FormatException($"Expected ',' or '}}' at character {index}");
            }
        }

        static List<object> ParseArray(string text, ref int index)
        {
            var result = new List<object>();
            index++;
            SkipWhitespace(text, ref index);
            if (index < text.Length && text[index] == ']') { index++; return result; }
            while (true)
            {
                result.Add(ParseValue(text, ref index));
                SkipWhitespace(text, ref index);
                if (index >= text.Length) throw new FormatException("Unterminated array");
                if (text[index] == ',') { index++; continue; }
                if (text[index] == ']') { index++; return result; }
                throw new FormatException($"Expected ',' or ']' at character {index}");
            }
        }

        static string ParseString(string text, ref int index)
        {
            index++;
            var builder = new System.Text.StringBuilder();
            while (index < text.Length)
            {
                var character = text[index++];
                if (character == '"') return builder.ToString();
                if (character != '\\') { builder.Append(character); continue; }
                if (index >= text.Length) break;
                var escape = text[index++];
                switch (escape)
                {
                    case '"': builder.Append('"'); break;
                    case '\\': builder.Append('\\'); break;
                    case '/': builder.Append('/'); break;
                    case 'b': builder.Append('\b'); break;
                    case 'f': builder.Append('\f'); break;
                    case 'n': builder.Append('\n'); break;
                    case 'r': builder.Append('\r'); break;
                    case 't': builder.Append('\t'); break;
                    case 'u':
                        if (index + 4 > text.Length) throw new FormatException("Truncated \\u escape");
                        builder.Append((char)int.Parse(text.Substring(index, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                        index += 4;
                        break;
                    default: throw new FormatException($"Unknown escape \\{escape}");
                }
            }
            throw new FormatException("Unterminated string");
        }

        static double ParseNumber(string text, ref int index)
        {
            var start = index;
            while (index < text.Length && "-+.eE0123456789".IndexOf(text[index]) >= 0) index++;
            if (start == index) throw new FormatException($"Expected a value at character {start}");
            return double.Parse(text.Substring(start, index - start), NumberStyles.Float, CultureInfo.InvariantCulture);
        }

        static void Expect(string text, ref int index, string literal)
        {
            if (string.CompareOrdinal(text, index, literal, 0, literal.Length) != 0)
                throw new FormatException($"Expected '{literal}' at character {index}");
            index += literal.Length;
        }
    }
}
