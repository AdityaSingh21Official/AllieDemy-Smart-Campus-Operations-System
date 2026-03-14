// Reusable components for the application

function loadSidebar(userRole, currentPage) {
  const sidebarContainer = document.getElementById("sidebar");
  if (!sidebarContainer) return;

  const navItems = getNavItems(userRole);

  const navHTML = navItems
    .map((item) => {
      const isActive = item.id === currentPage;

      return `
        <a
          href="${item.id}.html"
          class="flex items-center gap-3 px-4 py-3 rounded-lg transition-all
          ${isActive ? "bg-red-50 text-red-800" : "text-gray-700 hover:bg-gray-100"}"
        >
          ${item.icon}
          <span class="text-sm font-medium">${item.label}</span>
        </a>
      `;
    })
    .join("");

  sidebarContainer.innerHTML = `
    <div class="hidden lg:flex fixed inset-y-0 left-0 w-64 bg-white border-r border-gray-200 flex-col">

      <!-- Logo -->
      <div class="p-6 border-b border-gray-200">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-lg bg-red-800 text-white flex items-center justify-center font-semibold">
            A
          </div>
          <div>
            <div class="text-sm font-semibold text-gray-900">Avantika</div>
            <div class="text-xs text-gray-500">${userRole} Portal</div>
          </div>
        </div>
      </div>

      <!-- Nav -->
      <nav class="p-4 space-y-1 flex-1">
        ${navHTML}
      </nav>

      <!-- Logout -->
      <div class="p-4 border-t border-gray-200">
        <button
          onclick="logout()"
          class="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-red-50 hover:text-red-800"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/>
          </svg>
          <span class="text-sm font-medium">Logout</span>
        </button>
      </div>

    </div>
  `;
}

function loadMobileNav(userType, currentPage) {
  const mobileNavContainer = document.getElementById("mobileNav");
  if (!mobileNavContainer) return;

  const navItems = getNavItems(
    userType === "student"
      ? "Student"
      : userType === "warden"
        ? "Warden"
        : "Management",
  );

  const navHTML = navItems
    .map((item) => {
      const isActive = item.id === currentPage;
      return `
        <a href="${item.id}.html" class="flex flex-col items-center justify-center gap-1 py-2 px-2 rounded-lg ${isActive ? "bg-red-50 text-red-800" : "text-gray-600"}">
          ${item.icon}
          <span class="text-xs text-center">${item.label}</span>
        </a>
      `;
    })
    .join("");

  mobileNavContainer.innerHTML = `
    <div class="lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-lg z-50">
      <div class="flex justify-around items-center px-2 py-2">
        ${navHTML}
      </div>
    </div>
  `;
}

function getNavItems(userRole) {
  const icons = {
    home: '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>',
    fileText:
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>',
    mapPin:
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>',
    calendar:
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>',
    clipboardCheck:
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>',
    barChart:
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>',
  };

  if (userRole === "Student") {
    return [
      { id: "student-dashboard", label: "Home", icon: icons.home },
      {
        id: "raise-complaint",
        label: "Raise Complaints",
        icon: icons.fileText,
      },
      { id: "request-outing", label: "Request Outings", icon: icons.mapPin },
      { id: "events", label: "Events", icon: icons.calendar },
    ];
  } else if (userRole === "Warden") {
    return [
      { id: "warden-dashboard", label: "Home", icon: icons.home },
      { id: "outing-approval", label: "Approvals", icon: icons.clipboardCheck },
      {
        id: "warden-schedule-settings",
        label: "Schedule",
        icon: icons.calendar,
      },
    ];
  } else if (userRole === "Management") {
    return [
      { id: "management-dashboard", label: "Home", icon: icons.home },
      { id: "complaint-handling", label: "Complaints", icon: icons.fileText },
      { id: "create-event", label: "Events", icon: icons.calendar },
      { id: "event-votes", label: "Votes", icon: icons.barChart },
    ];
  }
  return [];
}

function logout() {
  sessionStorage.clear();
  window.location.href = "index.html";
}
