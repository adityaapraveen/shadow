//go:build linux && cgo

package backend

/*
#cgo pkg-config: gio-2.0
#include <gio/gio.h>
#include <stdlib.h>

// Keep the filename out of child-process arguments. Only request selection.
static gboolean show_item(const char *uri) {
    GDBusConnection *bus = g_bus_get_sync(G_BUS_TYPE_SESSION, NULL, NULL);
    if (!bus) return FALSE;
    const char *items[] = {uri, NULL};
    GVariant *reply = g_dbus_connection_call_sync(bus,
        "org.freedesktop.FileManager1", "/org/freedesktop/FileManager1",
        "org.freedesktop.FileManager1", "ShowItems",
        g_variant_new("(^ass)", items, ""), G_VARIANT_TYPE_UNIT,
        G_DBUS_CALL_FLAGS_NONE, 3000, NULL, NULL);
    g_object_unref(bus);
    if (!reply) return FALSE;
    g_variant_unref(reply);
    return TRUE;
}
*/
import "C"

import (
	"context"
	"net/url"
	"os"
	"path/filepath"
	"unsafe"

	"shadow/runtime"
)

func showItem(uri string) bool {
	value := C.CString(uri)
	defer C.free(unsafe.Pointer(value))
	return C.show_item(value) != 0
}

func revealCopy(ctx context.Context, dest runtime.FolderBinding, name string, staged receipt, send func(string) bool) string {
	current, err := openFolder(dest.Path)
	if err != nil {
		return "reveal_skipped"
	}
	defer current.fd.Close()
	if current.binding != dest || !runtime.ValidFilename(name) || staged.info == nil {
		return "reveal_skipped"
	}
	info, err := os.Lstat(current.path(name))
	if err != nil || !os.SameFile(info, staged.info) || ctx.Err() != nil {
		return "reveal_skipped"
	}
	uri := url.URL{Scheme: "file", Path: filepath.Join(dest.Path, name)}
	if !send(uri.String()) {
		return "reveal_uncertain"
	}
	return "reveal_requested"
}
