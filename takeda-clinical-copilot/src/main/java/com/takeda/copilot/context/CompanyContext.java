package com.takeda.copilot.context;

/**
 * Resolves the current company ID for multi-tenant scoping.
 * Hardcoded to 1 until authentication is implemented.
 */
public final class CompanyContext {

    public static final long DEFAULT_COMPANY_ID = 1L;

    private CompanyContext() {}

    public static long getCurrentCompanyId() {
        return DEFAULT_COMPANY_ID;
    }
}
