using Microsoft.AspNetCore.WebUtilities;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Utils;

namespace PublyApp.Api.Modules.Auth.Utils;

public static class AuthUtils {
	public static string CreateVerificationUrl(string token, string email) {
		// Path of the front-end app (using react router)
		return AuthUtils._CreateFrontUrl("/verify-email", token, email);
	}

	public static string CreateResetPasswordUrl(string token, string email) {
		// Path of the front-end app (using react router)
		return AuthUtils._CreateFrontUrl("/reset-password", token, email);
	}

	public static string GetFrontendLoginPageUrl() {
		// Path of the front-end app (using react router)
		return AuthUtils._CreateFrontUrl("/login");
	}

	public static string CreateAcceptInvitationUrl(string token, string email) {
		// Path of the front-end app (using react router)
		return AuthUtils._CreateFrontUrl("/accept-invitation", token, email);
	}

	private static string _CreateFrontUrl(string path) {
		var builder = new UriBuilder(AppEnvironment.Instance.FRONT_URL) {
			Path = path
		};

		return builder.Uri.ToString();
	}

	private static string _CreateFrontUrl(string path, string token, string email) {
		var builder = new UriBuilder(AppEnvironment.Instance.FRONT_URL) {
			Path = path
		};

		var queryParams = new Dictionary<string, string?> {
			["token"] = token,
			// Note: Don't lowercase - base64 is case-sensitive
			["id"] = CryptoUtils.EncryptString(email)
		};

		return QueryHelpers.AddQueryString(builder.Uri.ToString(), queryParams);
	}
}
