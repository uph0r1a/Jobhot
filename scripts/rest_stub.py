"""REST answers for the browser checks (glass/dark/shadow), built from the job dicts those scripts already define."""


def job_dto(job):
    return {**job, "workType": job.get("work_type"), "categoryName": job.get("category_name"), "createdAt": job.get("created_at"),
            "companyInfo": {"website": None, "size": None, "field": None, "address": None, "description": None}}


def reply(path, jobs, categories=(), extra=None):
    """The body for a GET under /api/v1, or None when the stub does not know the route."""
    route = path[len("/api/v1"):]
    if route in (extra or {}):
        return extra[route]
    if route == "/jobs":
        return {"items": [job_dto(j) for j in jobs], "page": 1, "pageSize": 100, "total": len(jobs)}
    if route.startswith("/jobs/") and route[6:].isdigit():
        return {"job": job_dto(jobs[0]), "relatedJobs": []}
    if route == "/categories":
        items = [{"id": n, "name": c["label"], "icon": c.get("icon"), "jobCount": c["count"]} for n, c in enumerate(categories, 1)]
        return {"items": items, "page": 1, "pageSize": 50, "total": len(items)}
    return None
