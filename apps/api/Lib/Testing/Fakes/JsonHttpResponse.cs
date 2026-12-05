using System.Net;
using System.Text;

namespace PublyApp.Api.Lib.Testing.Fakes;

/// <summary>Builds a JSON <see cref="HttpResponseMessage"/> for HTTP adapter and helper specs.</summary>
public static class JsonHttpResponse {
	public static HttpResponseMessage Create(int status, string json) {
		return new HttpResponseMessage((HttpStatusCode)status) {
			Content = new StringContent(json, Encoding.UTF8, "application/json"),
		};
	}
}
