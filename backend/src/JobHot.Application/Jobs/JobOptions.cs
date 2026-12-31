namespace JobHot.Application.Jobs;

/// <summary>BUG-12: the only values a posting can be created with. Forms read them from <c>/lookups/job-options</c>.</summary>
public static class JobOptions
{
    public static readonly IReadOnlyList<string> WorkTypes = ["Full-time", "Part-time", "Freelancer", "Thực tập"];
    public static readonly IReadOnlyList<string> Levels = ["Thực tập sinh", "Nhân viên", "Senior", "Trưởng nhóm", "Manager", "Giám đốc"];
    public static readonly IReadOnlyList<string> Experiences = ["Không yêu cầu", "Dưới 1 năm", "1-2 năm", "2-3 năm", "2-4 năm", "3-5 năm", "Trên 5 năm"];
    public static readonly IReadOnlyList<string> Locations = ["Hà Nội", "Hồ Chí Minh", "Đà Nẵng", "Hải Phòng", "Cần Thơ"];
}
