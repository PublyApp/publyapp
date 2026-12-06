using System.Diagnostics;

namespace PublyApp.Api.Lib.Testing.Diagnostics;

/// <summary>
/// One bounded child-process runner for the fixtures and guard specs. Both streams are
/// drained concurrently (a child holding a redirected stream open can never wedge the
/// wait), the wait is raced against a timeout or the caller's cancellation, and either
/// path kills the WHOLE process tree — a grandchild <c>dotnet</c> can otherwise survive a
/// single-PID kill and keep the pipes open. The exit wait and the post-kill reads are
/// bounded too, so a surviving grandchild cannot re-hang the caller. Callers translate
/// <see cref="Result.TimedOut"/> into their own failure message; a caller cancellation
/// surfaces as <see cref="OperationCanceledException"/>.
/// </summary>
internal static class ProcessRunner {
	public sealed record Result(int ExitCode, string Stdout, string Stderr, bool TimedOut);

	public static async Task<Result> RunAsync(
		ProcessStartInfo startInfo,
		TimeSpan timeout,
		CancellationToken cancellationToken = default
	) {
		using var process = Process.Start(startInfo);
		if (process is null) {
			throw new InvalidOperationException(
				$"Failed to spawn '{startInfo.FileName}'."
			);
		}

		var stdoutTask = process.StandardOutput.ReadToEndAsync();
		var stderrTask = process.StandardError.ReadToEndAsync();
		var exitTask = process.WaitForExitAsync(CancellationToken.None);

		using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
		var finished = await Task.WhenAny(exitTask, Task.Delay(timeout, deadline.Token));
		deadline.Cancel();
		if (finished != exitTask) {
			ProcessRunner._TryKillEntireProcessTree(process);
			await ProcessRunner._AwaitExitAfterKillAsync(exitTask);
			if (cancellationToken.IsCancellationRequested) {
				throw new OperationCanceledException(cancellationToken);
			}

			return new Result(
				-1,
				await ProcessRunner._ReadWithGraceAsync(stdoutTask),
				await ProcessRunner._ReadWithGraceAsync(stderrTask),
				TimedOut: true
			);
		}

		return new Result(
			process.ExitCode,
			await stdoutTask,
			await stderrTask,
			TimedOut: false
		);
	}

	private static void _TryKillEntireProcessTree(Process process) {
		try {
			process.Kill(entireProcessTree: true);
		} catch (InvalidOperationException) {
			// The process exited between the timeout firing and this call — nothing to clean up.
		}
	}

	// WaitForExitAsync also finishes the redirected-stream flush, so it can stay pending
	// while a surviving grandchild holds a pipe open. Await it under the same grace as the
	// reads: the common case completes (nothing is abandoned before Dispose), and the
	// pathological case is bounded instead of hanging the caller.
	private static async Task _AwaitExitAfterKillAsync(Task exitTask) {
		using var grace = new CancellationTokenSource();
		var finished = await Task.WhenAny(
			exitTask,
			Task.Delay(TimeSpan.FromSeconds(5), grace.Token)
		);
		grace.Cancel();
		if (finished == exitTask) {
			await exitTask;
		}
	}

	private static async Task<string> _ReadWithGraceAsync(Task<string> readTask) {
		using var timeoutCts = new CancellationTokenSource();
		var finished = await Task.WhenAny(
			readTask,
			Task.Delay(TimeSpan.FromSeconds(5), timeoutCts.Token)
		);
		timeoutCts.Cancel();
		if (finished != readTask) {
			return "(unavailable — a surviving grandchild process may still hold the stream open)";
		}

		return await readTask;
	}
}
