"""REST answers for the browser checks (glass/dark/shadow), built from the job dicts those scripts already define."""


def job_dto(job):
    # The app validates every field (src/lib/api.generated.ts): a key that is missing, not just null, turns the job page into an error.
    empty = dict.fromkeys(["logo", "salary", "description", "requirements", "benefits", "responsibilities", "quantity", "gender", "experience", "categoryId", "categoryName", "categoryIcon", "applicants", "deadline", "createdAt", "salaryMin", "salaryMax", "workMode"])
    return {**empty, "status": "active", "salaryNegotiable": False, "salaryCurrency": "VND", "companyVerified": False, "requiresCv": False, "isOpen": True, "daysLeft": None, **job, "workType": job.get("work_type"), "categoryName": job.get("category_name"), "createdAt": job.get("created_at"),
            "companyInfo": {"website": None, "size": None, "field": None, "address": None, "description": None}}


def reply(path, jobs, categories=(), extra=None):
    """The body for a GET under /api/v1, or None when the stub does not know the route."""
    route = path[len("/api/v1"):]
    if route == "/billing":  # MIG-12: the employer plans tab (builds with VITE_BILLING=true)
        return {"name": "An", "company": "Công ty Ánh Dương", "ready": True, "plan": "Pro", "expires": "2030-01-20T00:00:00Z", "left": 2,
                "jobs": [{"id": 1, "title": "Chuyên viên đào tạo và phát triển nguồn nhân lực cấp cao khu vực miền Bắc", "location": "Hà Nội", "until": None},
                         {"id": 2, "title": "Kế toán", "location": "Đà Nẵng", "until": "2030-01-10T00:00:00Z"}],
                "history": [{"id": "3f2b6c1a-9d4e-4b7a-8c2f-1a5e7d9b0c34", "plan": "Pro", "amount": 499000, "months": 1, "paidAt": "2029-12-21T00:00:00Z", "expiresAt": "2030-01-20T00:00:00Z"}]}
    if route == "/me/consent":  # SEC-20: asked, so the checks see the notice
        return {"required": True, "version": "2026-12-28"}
    if route == "/me/account/sessions":  # FEAT-06
        return [{"id": "a", "userAgent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140", "createdAt": "2030-01-01T00:00:00Z", "current": True},
                {"id": "b", "userAgent": "Mozilla/5.0 (Android 15) Firefox/140", "createdAt": "2030-01-02T00:00:00Z", "current": False}]
    if route in (extra or {}):
        return extra[route]
    if route == "/jobs/search":  # FEAT-07: one page, as the server would send it
        empty = {key: [] for key in ("type", "level", "category", "mode", "experience", "company")}
        return {"items": [job_dto(j) for j in jobs[:10]], "page": 1, "pageSize": 10, "total": len(jobs), "facets": empty, "words": [], "featuredIds": []}
    if route == "/jobs":
        return {"items": [job_dto(j) for j in jobs], "page": 1, "pageSize": 100, "total": len(jobs)}
    if route.startswith("/jobs/") and route[6:].isdigit():
        return {"job": job_dto(jobs[0]), "relatedJobs": []}
    if route == "/categories":
        items = [{"id": n, "name": c["label"], "icon": c.get("icon"), "jobCount": c["count"]} for n, c in enumerate(categories, 1)]
        return {"items": items, "page": 1, "pageSize": 50, "total": len(items)}
    return None
