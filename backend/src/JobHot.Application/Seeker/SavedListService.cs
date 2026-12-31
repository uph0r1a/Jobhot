using System.Text;
using JobHot.Application.Common;

namespace JobHot.Application.Seeker;

public record SavedList(int Id, string Name, int Count);
public record SavedLists(IReadOnlyList<SavedList> Lists, int Unsorted);

/// <summary>NEW-155. Every method is scoped to its owner: another person's list or bookmark does not exist.</summary>
public interface ISavedListRepository
{
    Task<SavedLists> ListAsync(int userId, CancellationToken ct);
    /// <summary>Null when the person already has that exact name.</summary>
    Task<int?> CreateAsync(int userId, string name, CancellationToken ct);
    Task<bool> RenameAsync(int userId, int listId, string name, CancellationToken ct);
    /// <summary>The bookmarks stay, unsorted.</summary>
    Task<bool> DeleteAsync(int userId, int listId, CancellationToken ct);
    /// <summary>False unless the job is saved by this person and the list (if any) is theirs.</summary>
    Task<bool> AssignAsync(int userId, int jobId, int? listId, CancellationToken ct);
}

public sealed class SavedListService(ISavedListRepository repository)
{
    public const int MaxLists = 20;
    public const int MaxName = 50;

    private static readonly Error ListMissing = new(ErrorKind.NotFound, "saved_list.not_found", "Không tìm thấy danh sách.");
    private static readonly Error Duplicate = new(ErrorKind.Conflict, "saved_list.duplicate", "Bạn đã có danh sách tên này.");

    public Task<SavedLists> ListAsync(int userId, CancellationToken ct) => repository.ListAsync(userId, ct);

    public async Task<Result<int>> CreateAsync(int userId, string? name, CancellationToken ct)
    {
        var lists = (await repository.ListAsync(userId, ct)).Lists;
        if (lists.Count >= MaxLists)
            return Result<int>.Failure(new(ErrorKind.Conflict, "saved_list.limit", $"Tối đa {MaxLists} danh sách."));
        var (clean, error) = Check(name, lists, null);
        if (error is not null) return Result<int>.Failure(error);
        return await repository.CreateAsync(userId, clean, ct) is { } id ? Result<int>.Success(id) : Result<int>.Failure(Duplicate);
    }

    public async Task<Error?> RenameAsync(int userId, int listId, string? name, CancellationToken ct)
    {
        var lists = (await repository.ListAsync(userId, ct)).Lists;
        if (lists.All(list => list.Id != listId)) return ListMissing;
        var (clean, error) = Check(name, lists, listId);
        if (error is not null) return error;
        return await repository.RenameAsync(userId, listId, clean, ct) ? null : Duplicate;
    }

    public async Task<Error?> DeleteAsync(int userId, int listId, CancellationToken ct) =>
        await repository.DeleteAsync(userId, listId, ct) ? null : ListMissing;

    public async Task<Error?> AssignAsync(int userId, int jobId, int? listId, CancellationToken ct) =>
        await repository.AssignAsync(userId, jobId, listId, ct) ? null : ListMissing;

    private static (string Name, Error? Error) Check(string? input, IReadOnlyList<SavedList> lists, int? self)
    {
        var name = (input ?? "").Trim().Normalize(NormalizationForm.FormC);
        if (name.Length is 0 or > MaxName || name.Any(char.IsControl))
            return (name, new(ErrorKind.Validation, "saved_list.name", $"Tên danh sách phải có từ 1 đến {MaxName} ký tự."));
        var taken = lists.Any(list => list.Id != self && string.Equals(list.Name, name, StringComparison.OrdinalIgnoreCase));
        return (name, taken ? Duplicate : null);
    }
}
