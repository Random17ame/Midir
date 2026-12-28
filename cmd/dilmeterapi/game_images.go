package main

import (
	"io/fs"
	"net/http"

	"github.com/Marcentus/Midir/internal/iconatlas"
)

// Keep the existing public paths and all normal image consumers unchanged.
func gameImagesHandler() (http.Handler, error) {
	imagesFS, err := fs.Sub(staticData, "static_data/images")
	if err != nil {
		return nil, err
	}
	return http.StripPrefix("/images/", iconatlas.NewHandler(imagesFS, func(err error) { logger.Printf("Icon atlas: %v", err) })), nil
}
